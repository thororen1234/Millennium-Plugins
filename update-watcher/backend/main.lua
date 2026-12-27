local millennium = require("millennium")
local http = require("http")

---@ffi
---@param appId number
---@return string
function getNews(appId)
    if appId < 1 or appId > 4294967295 or appId % 1 ~= 0 then return "" end
    local url = "https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid="
        .. appId .. "&feeds=steam_community_announcements&count=100&maxlength=600"
    local response = http.get(url, {timeout = 10, follow_redirects = false})
    return response and response.status == 200 and response.body or ""
end

return {
    on_load = function()
        millennium.ready()
    end
}
