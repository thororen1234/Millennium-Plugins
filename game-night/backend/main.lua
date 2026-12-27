local millennium = require("millennium")
local http = require("http")

---@ffi
---@param ids string
---@return string
function storeGames(ids)
    if #ids > 550 or ids:find("[^0-9,]") then return "" end
    local apps = {}
    for id in ids:gmatch("%d+") do
        if #apps >= 50 or #id > 10 or id:sub(1, 1) == "0" or tonumber(id) > 4294967295 then return "" end
        apps[#apps + 1] = '{"appid":' .. id .. '}'
    end
    if #apps == 0 then return "" end
    local query = '{"ids":[' .. table.concat(apps, ",") .. '],"context":{"country_code":"US","language":"english"},'
        .. '"data_request":{"include_basic_info":true}}'
    local url = "https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json="
    local response = http.get(url .. query:gsub("[^%w_]", function(c)
        return string.format("%%%02X", c:byte())
    end), { timeout = 12 })
    if response and response.status == 200 then return response.body end
    return ""
end

return {
    on_load = function()
        millennium.ready()
    end
}
