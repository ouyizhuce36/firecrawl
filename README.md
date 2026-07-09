# Firecrawl 自部署 Actions 补丁

## 文件说明

| 文件 | 说明 |
|------|------|
| `playwright_modified.js` | 修改后的 Firecrawl playwright 引擎，把 actions 传给 playwright-service |
| `engines_patched.js` | 修改后的引擎选择器，开启 actions 标志 + 强制 playwright 引擎 |
| `playwright_service_api_patched.js` | 修改后的 playwright-service，支持 actions 处理 |
| `Firecrawl_3003_Actions_功能说明书.md` | 接口使用说明 |
| `Firecrawl_3003_Actions_工作日志.md` | 详细工作日志和故障排查 |

## 部署方式

所有修改通过 docker-compose volume 映射持久化：

```yaml
# api 服务
volumes:
  - /path/to/playwright_modified.js:/app/dist/src/scraper/scrapeURL/engines/playwright/index.js:ro
  - /path/to/engines_patched.js:/app/dist/src/scraper/scrapeURL/engines/index.js:ro
  - fdb-cluster-file:/var/fdb:ro

# playwright-service
volumes:
  - /path/to/playwright_service_api_patched.js:/usr/src/app/dist/api.js:ro
```
