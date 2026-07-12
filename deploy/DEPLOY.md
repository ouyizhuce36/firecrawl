# Firecrawl 双实例部署说明

本仓库包含 Firecrawl 自部署的补丁和配置，支持国内/国外双实例架构。

## 目录结构

```
deploy/
  docker-compose-cn.yaml      # 国内实例 (端口 3002)
  docker-compose-foreign.yaml  # 国外实例 (端口 3003)
  .env.example                 # 环境变量模板（脱敏）
patches/
  playwright_modified.js       # Playwright 引擎补丁
  engines_patched.js           # 引擎路由补丁
  playwright_service_api_patched.js  # Playwright 服务 API 补丁
  Firecrawl_3003_Actions_功能说明书.md
scripts/
  toutiao_publish.js           # 头条自动发布脚本
```

## 双实例架构

| 实例 | 端口 | 代理 | 用途 |
|------|------|------|------|
| 国内 (cn) | 3002 | http://192.168.1.11:7899 | 国内站点 |
| 国外 (foreign) | 3003 | http://192.168.1.100:8888 | 国外站点 |

两套实例各自独立运行，共用同一套补丁文件（挂载 volume 注入容器）。

## 部署步骤

### 1. 准备环境

```bash
# 克隆仓库
git clone https://github.com/ouyizhuce36/firecrawl.git
cd firecrawl
```

### 2. 配置环境变量

```bash
cp deploy/.env.example .env
# 编辑 .env，填入实际密码和密钥
```

### 3. 创建补丁文件目录

补丁文件在 `patches/` 目录下，docker-compose 中通过 volume 挂载到容器内。
请确保挂载路径与 docker-compose 中的 `volumes:` 配置一致。

### 4. 启动国内实例

```bash
docker compose -f deploy/docker-compose-cn.yaml up -d
```

### 5. 启动国外实例

国外实例需要用独立的项目名称，避免与国内实例冲突：

```bash
cd /path/to/foreign-deploy
cp /path/to/firecrawl/deploy/docker-compose-foreign.yaml ./
cp /path/to/firecrawl/.env ./.env
# 修改 .env 中的端口和代理配置
# PORT=3003
# PROXY_SERVER=http://192.168.1.100:8888
# COMPOSE_PROJECT_NAME=firecrawl-foreign
# ALLOW_LOCAL_WEBHOOKS=true
docker compose -f docker-compose-foreign.yaml up -d
```

## 补丁说明

### playwright_modified.js
修改 Playwright 引擎，支持 actions 参数传递和浏览器会话管理。

### engines_patched.js
修改引擎路由，增加对 /browsers 接口的支持。

### playwright_service_api_patched.js
在 Playwright 服务上增加 /browsers 会话管理接口（创建/执行/销毁）。

## 挂载 volume 说明

docker-compose 中通过 volume 将补丁文件挂载到容器内替换原文件：

- `playwright_service_api_patched.js` → playwright-service 容器 `/usr/src/app/dist/api.js`
- `playwright_modified.js` → api 容器 `/app/dist/src/scraper/scrapeURL/engines/playwright/index.js`
- `engines_patched.js` → api 容器 `/app/dist/src/scraper/scrapeURL/engines/index.js`

## API 使用

### 基础抓取

```bash
curl -X POST http://localhost:3003/v1/scrape \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com", "formats": ["markdown"]}'
```

### 带 Actions 的抓取

```bash
curl -X POST http://localhost:3003/v1/scrape \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://example.com",
    "formats": ["markdown"],
    "actions": [
      {"type": "wait", "milliseconds": 2000}
    ]
  }'
```

### 浏览器会话管理

```bash
# 创建会话
curl -X POST http://localhost:3000/browsers \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com"}'

# 执行代码
curl -X POST http://localhost:3000/browsers/{sessionId}/exec \
  -H "Content-Type: application/json" \
  -d '{"code": "document.title", "waitMs": 1000}'

# 销毁会话
curl -X DELETE http://localhost:3000/browsers/{sessionId}
```

## 注意事项

- 代理是必需的，playwright-service 需要通过代理访问外部站点
- ALLOW_LOCAL_WEBHOOKS=true 可以跳过 playwright-service 的 DNS 安全检查
- 补丁文件路径在 docker-compose 中硬编码，部署时需根据实际路径调整
