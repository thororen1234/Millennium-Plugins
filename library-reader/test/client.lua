local id = arg[1]
package.loaded.millennium = { ready = function() end }
package.loaded.utils = {
    getenv = os.getenv,
    write_file = function(path, data)
        local file = assert(io.open(path, "wb"))
        assert(file:write(data))
        return file:close()
    end,
    read_file = function(path)
        local file = assert(io.open(path, "rb"))
        local query = file:read("*a")
        file:close()
        return query
    end
}
package.loaded.fs = {
    exists = function(path)
        local file = io.open(path, "rb")
        if not file then return false end
        file:close()
        return true
    end,
    rename = os.rename,
    remove = os.remove,
    is_symlink = function() return false end,
    is_file = function() return true end,
    file_size = function() return 64 end,
    join = function(...) return table.concat({...}, "/") end,
    list = function(path)
        return {{ name = id, path = path .. "/" .. id, is_file = false, is_directory = false }}
    end
}

local plugin = dofile("backend/main.lua")
plugin.on_load()
if arg[2] then
    assert(beginRead() == '{"appId":42,"op":"achievements"}')
    assert(finishRead('{"op":"achievements","data":[]}'))
else
    local saved = '[{"giftId":"18446744073709551614","from":"Alice","note":"猫"}]'
    assert(giftHistory("123") == "[]")
    assert(not saveGiftHistory("../bad", saved))
    assert(saveGiftHistory("123", saved))
    assert(giftHistory("123") == saved)
    assert(giftHistory("456") == "[]")
    assert(saveGiftHistory("123", "[]"))
    assert(giftHistory("123") == "[]")
    assert(os.remove(os.getenv("HOME") .. "/.library-reader/gifts-123.json"))
    assert(beginRead() == '{"op":"library"}')
    assert(finishRead('[{"appId":42,"name":"' .. string.rep("猫", 500000) .. '"}]'))
end
plugin.on_unload()
