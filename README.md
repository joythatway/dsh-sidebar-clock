# 侧边栏时钟（Sidebar Clock）

在 DeepSeek Harness Web 界面**左侧栏底部**显示时间、DeepSeek 余额、今日已用和峰/谷状态；余额低于 **¥5** 时在同一个位置预警。

## 显示行为

- 展开时第一行是 `HH:MM:SS` 和 `峰价` / `谷价`；第二行是 `余额 ¥x.xx` 与 `今日已用 ≈¥x.xx`。
- 低于 ¥5 时额外显示一行红色预警；浏览器已允许通知时，每次跌破还会发一次桌面通知。
- 侧边栏收成 56px 轨道时保留时间、峰/谷和余额；今日已用和完整说明放在悬停提示中。
- 点击整个模块（或键盘 Enter / 空格）手动刷新余额；自动刷新约每分钟一次，切回窗口时也会刷新。
- 时间跟随系统时区，24 小时制，每秒刷新。峰谷始终按北京时间判断。

## 数据口径

- **余额**：优先使用 DSH 中的 `DEEPSEEK_API_KEY` 查询 DeepSeek 官方余额接口；没有可用 Key 或 Key 请求失败时，回退到 DSH 的 DeepSeek 账号余额服务。密钥只在 Host 侧使用，不会发到页面。
- **今日已用**：DeepSeek 没有公开的“当日账单”接口，因此沿用原挂件的余额观测口径：余额下降记为消费，充值或赠金增加不会冲掉已有消费。DSH 未运行时的消费可能缺失；这类日期会带 `≥` 和“观测不全”提示。
- **峰谷**：本地同时安装“谷价时发送”时，直接引用它的 `window.js` 和 `holidays.js`，两边共用同一份规则；独立克隆或安装本仓库时，使用随包携带的 `schedule/` 同源快照，保证仓库可以单独使用。
- **预警**：`< ¥5` 时每次加载都常驻显示；桌面通知只在一次连续低余额期间触发一次，充值回到阈值以上后重置。

账本位于 `$DSH_HOME/sidebar-clock/ledger.json`（默认 `~/.dsh/sidebar-clock/ledger.json`）。首次运行会从旧挂件账本迁入历史数据，并在同目录留下旧账本备份；原挂件文件不改动。

## 文件

| 文件 | 作用 |
| --- | --- |
| `cordis.patch.yml` | 插入 `sidebar-clock` 这一行 |
| `index.js` | Host：余额取数、账本写入、同源状态路由、每分钟刷新 |
| `ledger.js` | 纯记账逻辑：金额定点、余额变化、缺失时段标记、旧账本迁入 |
| `schedule/window.js` | 独立安装时使用的峰谷计算快照 |
| `schedule/holidays.js` | 独立安装时使用的法定节假日表 |
| `client.js` | 注册 `sidebar.footer.action`，渲染时间、余额、今日已用、峰谷、预警 |
| `test/ledger-test.mjs` | 记账与 2027 峰谷边界测试 |
| `CHANGELOG.md` | 版本变更记录 |
| `locale/*.json` | 插件管理器里显示的标题/描述 |
| `icon.svg` | 插件图标 |

## 调整

- 改预警阈值：修改 `index.js` 顶部的 `LOW_BALANCE`。
- 改刷新频率：修改 `index.js` 的 `POLL_MS`。
- 想放到「Remote」左边/右边：改 `client.js` 里的 `order`（现在是 `-10`）。

## 版本

- 当前版本：`1.1.0`
- 变更记录：[CHANGELOG.md](CHANGELOG.md)
- GitHub：<https://github.com/joythatway/dsh-sidebar-clock>
- 许可证：[MIT](LICENSE)
