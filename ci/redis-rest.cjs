// Local test transport only. Keep commands and script text intact.
const http = require("node:http");
const Redis = require("ioredis");
const clients = Array.from({ length: 4 }, (_, db) =>
  new Redis({ host: "127.0.0.1", port: 6379, db, maxRetriesPerRequest: 1 })
);

http.createServer(async (req, res) => {
  res.setHeader("content-type", "application/json");
  try {
    const route = /^\/([0-3])(?:\/(multi-exec|pipeline))?\/?$/.exec(req.url);
    if (!route || req.method !== "POST") throw new Error("Invalid test endpoint");
    const [, id, op] = route;
    const redis = clients[Number(id)];
    let data = "";
    req.setEncoding("utf8");
    for await (const part of req) data += part;
    const cmd = JSON.parse(data);
    const encode = value => {
      if (Array.isArray(value)) return value.map(encode);
      return typeof value === "string" && req.headers["upstash-encoding"] === "base64"
        ? Buffer.from(value).toString("base64") : value;
    };
    const format = ([error, value]) => error ? { error: error.message } : { result: encode(value) };
    const run = async ([name, ...args]) => {
      try {
        return format([null, await redis.call(name, ...args)]);
      } catch (error) {
        return format([error]);
      }
    };
    const result = op === "multi-exec" ? (await redis.multi(cmd).exec()).map(format)
      : op === "pipeline" ? await Promise.all(cmd.map(run)) : await run(cmd);
    res.end(JSON.stringify(result));
  } catch (error) {
    res.writeHead(400);
    res.end(JSON.stringify({ error: error.message }));
  }
}).listen(18486, "127.0.0.1");
