local millennium = require("millennium")
local fs = require("fs")
local utils = require("utils")
local windows = jit.os == "Windows"
local mac = jit.os == "OSX"
local requests = windows and fs.join(utils.getenv("LOCALAPPDATA"), "Millennium", "LibraryReader")
    or fs.join(utils.getenv("HOME"), ".library-reader")
local AF_UNIX, SOCK_STREAM = 1, 1
local SOL_SOCKET = mac and 0xffff or 1
local SO_SNDTIMEO = mac and 0x1005 or 21
local MSG_NOSIGNAL = mac and 0x80000 or 0x4000
local pipe, fd, ffi, addr, timeout

if not windows then
    ffi = require("ffi")
    addr = ffi.new(mac
        and "struct { uint8_t sun_len; uint8_t sun_family; char sun_path[104]; }"
        or "struct { uint16_t sun_family; char sun_path[108]; }")
    addr.sun_family = AF_UNIX
    if mac then addr.sun_len = ffi.sizeof(addr) end
    timeout = ffi.new("long[2]", 5, 0)
    ffi.cdef[[
        int mkdir(const char *path, unsigned int mode);
        int socket(int domain, int type, int protocol);
        int setsockopt(int fd, int level, int option, const void *value, unsigned int len);
        int connect(int fd, const void *addr, unsigned int len);
        long send(int fd, const void *data, size_t size, int flags);
        int close(int fd);
    ]]
end

local function gift_path(account)
    if not account:match("^%d+$") or #account > 20 or fs.is_symlink(requests) then return nil end
    return fs.join(requests, "gifts-" .. account .. ".json")
end

---@ffi
---@param account string
---@return string
function giftHistory(account)
    local path = gift_path(account)
    if not path or fs.is_symlink(path) then return "" end
    if not fs.exists(path) then return "[]" end
    return fs.is_file(path) and utils.read_file(path) or ""
end

---@ffi
---@param account string
---@param history string
---@return boolean
function saveGiftHistory(account, history)
    local path = gift_path(account)
    if not path or fs.is_symlink(path) then return false end
    if not fs.exists(requests) then
        if windows then
            fs.create_directories(requests)
        elseif ffi.C.mkdir(requests, 448) ~= 0 then
            return false
        end
    end
    local temp = path .. ".tmp"
    if fs.is_symlink(temp) or not utils.write_file(temp, history) then return false end
    if fs.rename(temp, path) then return true end
    fs.remove(temp)
    return false
end

local function disconnect()
    if pipe then
        pipe:close()
        pipe = nil
    elseif fd then
        ffi.C.close(fd)
        fd = nil
    end
end

---@ffi
---@return string
function saleWatches()
    local path = fs.join(requests, "watches.json")
    if fs.exists(path) and not fs.is_symlink(path) and fs.is_file(path) then
        return utils.read_file(path) or "[]"
    end
    return "[]"
end

---@ffi
---@return string
function beginRead()
    disconnect()
    for _, entry in ipairs(fs.list(requests) or {}) do
        local valid = not entry.is_symlink and #entry.name == 32 and entry.name:match("^%x+$")
        if valid and windows and entry.size == 0 and fs.remove(entry.path) then
            pipe = io.open([[\\.\pipe\library-reader-]] .. entry.name, "r+b")
        elseif valid and not windows and not entry.is_file and not entry.is_directory
            and #entry.path < ffi.sizeof(addr.sun_path) then
            ffi.copy(addr.sun_path, entry.path)
            fd = ffi.C.socket(AF_UNIX, SOCK_STREAM, 0)
            if fd < 0 then
                fd = nil
                return ""
            end
            if ffi.C.setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, timeout, ffi.sizeof(timeout)) ~= 0
                or ffi.C.connect(fd, addr, ffi.sizeof(addr)) ~= 0 then
                disconnect()
            end
        end
        if pipe or fd then
            local path = entry.path .. ".query"
            if not fs.exists(path) then return '{"op":"library"}' end
            if not fs.is_symlink(path) and fs.is_file(path) and (fs.file_size(path) or math.huge) <= 4096 then
                local query = utils.read_file(path)
                if query and #query > 0 then return query end
            end
            disconnect()
        end
    end
    return ""
end

---@ffi
---@param games string
---@return boolean
function finishRead(games)
    if pipe then
        local ok = pipe:write(games)
        local closed = pipe:close()
        pipe = nil
        return ok ~= nil and closed ~= nil
    end
    if not fd then return false end
    local data = ffi.cast("const char *", games)
    local offset = 0
    while offset < #games do
        local sent = tonumber(ffi.C.send(fd, data + offset, #games - offset, MSG_NOSIGNAL))
        if sent <= 0 then break end
        offset = offset + sent
    end
    disconnect()
    return offset == #games
end

return {
    on_load = function()
        millennium.ready()
    end,
    on_unload = disconnect
}
