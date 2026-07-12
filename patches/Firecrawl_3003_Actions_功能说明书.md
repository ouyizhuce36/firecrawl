# Firecrawl 3003 Actions 功能说明书

## 概述

自部署 Firecrawl（`http://192.168.1.100:3003/v1/scrape`）已支持 Actions（浏览器操作）功能，跟官方接口完全一致，只有一个端口。

## 架构

```
客户端
  │ POST /v1/scrape (含 actions 参数)
  ▼
Firecrawl 3003 ──→ playwright-service（内部容器）
                        │
                        ▼ Playwright
                  执行 fill/click/wait/截图等
                        │
                  返回 HTML/Markdown
```

没有额外端口，没有代理劫持，就是原版 Firecrawl 加了 actions 支持。

## 使用方式

### 基础抓取

```bash
curl -X POST http://192.168.1.100:3003/v1/scrape \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com", "formats": ["markdown"]}'
```

### 带 Actions 的抓取

```bash
curl -X POST http://192.168.1.100:3003/v1/scrape \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://www.baidu.com",
    "formats": ["markdown"],
    "actions": [{"type": "wait", "milliseconds": 2000}]
  }'
```

### Python SDK 调用

```python
from firecrawl import FirecrawlApp

app = FirecrawlApp(api_url="http://192.168.1.100:3003", api_key=***)

# 基础抓取
result = app.scrape_url("https://example.com")

# 带 actions 的抓取
result = app.scrape_url("https://www.baidu.com", params={
    "actions": [{"type": "wait", "milliseconds": 2000}]
})
```

## 支持的 Actions 类型

| 类型 | 说明 | 参数 |
|------|------|------|
| `wait` | 等待指定毫秒数 | `milliseconds` |
| `write` | 填写输入框（官方参数名） | `selector`（CSS 选择器）, `text` |
| `click` | 点击元素 | `selector` |
| `press` | 按键操作 | `selector`, `key`（如 Enter、Tab） |
| `scroll` | 滚动页面 | `direction`（up/down/top/bottom） |
| `screenshot` | 截图（返回 base64） | 无（需在 formats 里加 screenshot） |
| `executeJavascript` | 执行 JS 代码 | `script`（JS 脚本） |

## 示例：登录流程

```bash
curl -X POST http://192.168.1.100:3003/v1/scrape \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://example.com/login",
    "formats": ["markdown"],
    "actions": [
      {"type": "write", "selector": "#username", "text": "myuser"},
      {"type": "write", "selector": "#password", "text": "mypass"},
      {"type": "click", "selector": "#login-btn"},
      {"type": "wait", "milliseconds": 3000}
    ]
  }'
```

## 注意事项

- 只有 `http://192.168.1.100:3003/v1/scrape` 一个入口
- 代理走 `http://192.168.1.11:7899`
- 不支持官方付费版 Fire Engine，但自部署版功能已够
