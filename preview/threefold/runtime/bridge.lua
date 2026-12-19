-- threefold.runtime.bridge
-- Machine-readable control interface for automation (tours, replays).
-- HTML5: the page keeps a command queue (window.threefold_bridge, installed by
-- the automation runner); this module polls it once per frame with html5.run,
-- runs the command and posts the JSON result back.
-- Native (desktop): only when THREEFOLD_BRIDGE_PORT is set (by the automation;
-- never in a player's environment), the game listens on 127.0.0.1:<port> for
-- one client sending newline-delimited JSON commands and answers each with a
-- line {"id": ..., "result": ...}. Handlers are registered by the runtime
-- components (preview.script, player, interact).
local M = { handlers = {} }

local function json_encode(v)
    return json.encode(v)
end

function M.register(name, fn) M.handlers[name] = fn end

local pending = nil -- a command that takes several frames: { id, co }

-- native transport (LuaSocket, part of Defold)
local tcp = nil -- { server, client, buf }
local function native_port()
    if html5 or not os or not os.getenv then return nil end
    return tonumber(os.getenv("THREEFOLD_BRIDGE_PORT") or "")
end

local function native_next()
    if not tcp then
        local port = native_port()
        if not port then return "" end
        local server = socket.tcp()
        server:setoption("reuseaddr", true)
        assert(server:bind("127.0.0.1", port))
        assert(server:listen(1))
        server:settimeout(0)
        tcp = { server = server, buf = "" }
        print("THREEFOLD_BRIDGE listening on 127.0.0.1:" .. port)
    end
    if not tcp.client then
        local c = tcp.server:accept()
        if not c then return "" end
        c:settimeout(0)
        tcp.client = c
    end
    local data, err, partial = tcp.client:receive(8192)
    local chunk = data or partial
    if chunk and #chunk > 0 then tcp.buf = tcp.buf .. chunk end
    if err == "closed" then tcp.client:close(); tcp.client = nil end
    local line, rest = tcp.buf:match("^([^\n]*)\n(.*)$")
    if not line then return "" end
    tcp.buf = rest
    return line
end

function M.poll()
    if not html5 and not native_port() then return end
    if pending then
        local ok, done, result = coroutine.resume(pending.co)
        if not ok then M.reply(pending.id, { ok = false, error = tostring(done) }); pending = nil
        elseif coroutine.status(pending.co) == "dead" then M.reply(pending.id, done or { ok = true }); pending = nil end
        return
    end
    local raw = html5 and html5.run("window.threefold_bridge ? window.threefold_bridge.next() : ''") or native_next()
    if not raw or raw == "" then return end
    local ok, cmd = pcall(json.decode, raw)
    if not ok or type(cmd) ~= "table" then return end
    local fn = M.handlers[cmd.cmd]
    if not fn then
        local names = {}
        for k in pairs(M.handlers) do names[#names + 1] = k end
        table.sort(names)
        M.reply(cmd.id, { ok = false, error = "unknown command '" .. tostring(cmd.cmd) .. "'. Known: " .. table.concat(names, ", ") })
        return
    end
    -- every handler runs as a coroutine so it can wait frames (coroutine.yield())
    local co = coroutine.create(function() return fn(cmd) end)
    local ok2, res = coroutine.resume(co)
    if not ok2 then M.reply(cmd.id, { ok = false, error = tostring(res) })
    elseif coroutine.status(co) == "dead" then M.reply(cmd.id, res or { ok = true })
    else pending = { id = cmd.id, co = co } end
end

function M.reply(id, result)
    if result.ok == nil then result.ok = true end
    if not html5 then
        if tcp and tcp.client then
            -- blocking for the write: a state snapshot can exceed the socket buffer
            tcp.client:settimeout(10)
            tcp.client:send(json_encode({ id = id, result = result }) .. "\n")
            tcp.client:settimeout(0)
        end
        return
    end
    local s = json_encode(result):gsub("\\", "\\\\"):gsub("'", "\\'")
    html5.run("window.threefold_bridge.done(" .. tostring(id) .. ", '" .. s .. "')")
end

--- wait n frames inside a command handler
function M.wait_frames(n)
    for _ = 1, n do coroutine.yield() end
end

return M
