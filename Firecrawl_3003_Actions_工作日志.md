# Firecrawl 3003 Actions 工作日志

## 架构（2026-07-09 最终版）

```
客户端 → Firecrawl 3003（/v1/scrape）→ playwright-service（内部）→ Playwright 浏览器 → 返回结果
```

**只有一个端口：3003。** 没有 3100，没有代理劫持。

## 修改了哪些文件

### 1. playwright 引擎（把 actions 传给 playwright-service）
- **宿主机路径：** `/home/lucky/browser-interaction/playwright_modified.js`
- **容器内路径：** `/app/dist/src/scraper/scrapeURL/engines/playwright/index.js`
- **作用：** 请求中带 actions 时，把 actions 参数一起传给 playwright-service（3000/scrape）
- **改动点：** 原来的 `scrapeURLWithPlaywright` 函数合并了 actions 和普通请求，统一调 PLAYWRIGHT_MICROSERVICE_URL

### 2. engines 引擎选择器（开启 actions 标志）
- **宿主机路径：** `/home/lucky/browser-interaction/engines_patched.js`
- **容器内路径：** `/app/dist/src/scraper/scrapeURL/engines/index.js`
- **改动点：**
  - 第 271 行：`actions: false` → `actions: true`
  - 第 562 行附近：加了 Force playwright engine 补丁（当 actions 请求时强制选 playwright 引擎）

### 3. playwright-service（内部浏览器服务，处理 actions）
- **宿主机路径：** `/home/lucky/browser-interaction/playwright_service_api_patched.js`
- **容器内路径：** `/usr/src/app/dist/api.js`
- **作用：** 在 `/scrape` 端点里加了 actions 处理逻辑，支持 wait/write/click/executeJavascript 等
- **改动点：** 加了 `executeActions()` 函数，在 `/scrape` 处理器里检测 actions 参数

### 4. docker-compose 配置（volume 映射持久化）
- **路径：** `/home/lucky/firecrawl-foreign/docker-compose.yaml`
- **改动点：**
  - api 服务的 volumes 段加了 playwright_modified.js 和 engines_patched.js 映射
  - playwright-service 的 volumes 段加了 playwright_service_api_patched.js 映射

## 相关服务

| 服务 | 端口 | 说明 |
|------|------|------|
| Firecrawl | 3003（对外） | 唯一入口，原版 Firecrawl |
| playwright-service | 3000（内部） | Docker 内部，Firecrawl 调用它执行浏览器操作 |
| tinyproxy 代理 | 宿主机 7899 | 容器外代理 |

## 如何验证
```bash
# 基础抓取
curl -X POST http://192.168.1.100:3003/v1/scrape \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com","formats":["markdown"]}'

# Actions 测试
curl -X POST http://192.168.1.100:3003/v1/scrape \
  -H "Content-Type: application/json" \
  -d '{"url":"https://www.baidu.com","formats":["markdown"],"actions":[{"type":"wait","milliseconds":2000}]}'
```

## 如果出了问题
1. 看 Firecrawl 容器日志：`docker logs firecrawl-foreign-api-1 --tail 50`
2. 看 playwright-service 日志：`docker logs firecrawl-foreign-playwright-service-1 --tail 50`
3. 检查 volume 映射：`docker inspect firecrawl-foreign-api-1 | jq '.[].Mounts'`
4. 容器重建后修改丢失？检查 docker-compose.yaml 的 volumes 段
5. 重启：`cd /home/lucky/firecrawl-foreign && docker compose down && docker compose up -d`

## 关键文件路径速查

| 文件 | 宿主机路径 |
|------|-----------|
| playwright 引擎修改 | `/home/lucky/browser-interaction/playwright_modified.js` |
| engines 引擎选择器修改 | `/home/lucky/browser-interaction/engines_patched.js` |
| playwright-service 修改 | `/home/lucky/browser-interaction/playwright_service_api_patched.js` |
| docker-compose | `/home/lucky/firecrawl-foreign/docker-compose.yaml` |
