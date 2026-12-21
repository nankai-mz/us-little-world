# 前端发布接口

本工具在本机发起，通过 OpenSSH 调用服务器的固定命令。仅支持本站现有托管版本的前端更新。Git 推送不会触发生产发布。持有专用私钥的人能替换用户浏览器加载的代码，须按生产权限保护。

## 一次性配置

管理员核实 ECS 主机 Ed25519 公钥后，将 `IP ssh-ed25519 公钥内容` 保存到本机用户目录的 `.ssh/us-web.hosts`。用 OpenSSH 创建单独的 Ed25519 密钥对 `.ssh/us-web`，仅本机用户可读。私钥不上传、不提交。执行 `py -3.12 scripts/front-bootstrap.py` 生成 `artifacts/us-web-bootstrap.txt`，审核后仅在目标 ECS 通过云助手单次执行。脚本安装固定接收程序并追加带 restrict 和强制命令的公钥。它不会修改现有密钥或替换已有接收程序。

## 发布

在仓库根目录运行以下命令。先确认构建产物保留线上体验入口和备案，核对摘要来源后再发布。

```powershell
py -3.12 scripts/publish-front.py status
py -3.12 scripts/publish-front.py check $package
py -3.12 scripts/publish-front.py publish $package --sha256 $approvedDigest
py -3.12 scripts/publish-front.py verify $package
```

发布会比对后端摘要，核对前端全量内容，若相同则跳过重启并执行公网验收。服务端加锁并检查旧清单摘要，仅从 ZIP 中提取允许的 dist 文件，沿用原后端和维护脚本。切换 current 后重启 us-web，服务端验收报错时自动切回并重启。网络中断后先查询 status 并运行 verify，本地验收失败不会触发第二次回滚。保留的历史目录由管理员按磁盘余量维护。

撤销时由服务器管理员在 /root/.ssh/authorized_keys 中核对公钥，移除对应的 us-web-front 那一行。保留其他登录方式。更换接收程序需要重新审核。不要对尚未合并线上体验功能的分支直接启用自动构建发布。
