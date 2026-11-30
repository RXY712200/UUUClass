# D.5 产品文档索引

本目录是最终产品的普通用户、操作员和发布准备文档入口；不包含真实凭据、
私钥、课堂记录或未授权的外部服务信息。

## 普通使用

- [教师/学生产品使用说明（根 README）](../README.md)
  - 安装/源码启动、教师服务器配置与学生加入文件的区别、名单/未知身份、
    屏幕/签到/抽查、练习/编辑/预览/本地保存/提交/批阅、图片、窗口策略、
    统计/历史、更新、诊断与恢复。
- [C2 课堂加入契约](C2-JOIN.md)：教师导出加入信息、学生导入和 TLS/限时
  凭据的技术契约（不是普通用户操作手册）。

## 操作员与部署

- [操作员准备与诊断](OPERATOR-READINESS.md)：角色/数据/日志路径、本地
  使用、私有候选与最终部署的边界、备份恢复。
- [服务端部署（D2 donor）](../deployment/server/README.md)：正式 15 槽
  服务器安装、启动、停止和诊断；实际命令仅在已授权的 Linux 主机执行。
- [配置模板说明](../config/README.md)：教师公开配置与操作员保护配置的
  字段区别，不含真实值。
- [15 槽所有者准备（D2 donor）](../modules/server-media/docs/OWNER_PROVISIONING.md)：
  AppId/AppKey/发行者引用/额度/宿主等实际字段；只由授权操作员在保护位置
  填写，不在聊天或仓库中展示。
- [供应商权利状态（D2 donor）](../modules/server-media/docs/RIGHTS.md)：
  Volcengine SDK、FFmpeg、frp 和项目许可的当前权利边界。

## 发布与分发

- [发布与分发准备](RELEASE-READINESS.md)：AtomGit 四个固定附件、QUIVELD
  指针、签名/校验、完整安装、物理验收先于公开发布的顺序，以及仍需所有者
  决策的版本、密钥、权利和宿主值。
- [Windows 打包（D3 donor）](../packaging/windows/README.md)：角色安装包、
  更新窗口、运行时载荷和最终构建前置条件。
- [Windows 运行时清单（D3 donor）](../packaging/windows/RUNTIME-MANIFEST.md)：
  已包含/排除的原生资产、LGPL/供应商权利边界和 staging 规则。
