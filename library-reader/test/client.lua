local id = arg[1]
package.loaded.millennium = { ready = function() end }
package.loaded.utils = { getenv = os.getenv }
package.loaded.fs = {
    join = function(...) return table.concat({...}, "/") end,
    list = function(path)
        return {{ name = id, path = path .. "/" .. id, is_file = false, is_directory = false }}
    end
}

local plugin = dofile("backend/main.lua")
plugin.on_load()
assert(beginRead())
assert(finishRead('[{"appId":42,"name":"' .. string.rep("猫", 500000) .. '"}]'))
plugin.on_unload()
