# 离线 Web 更新包

版本 0.6.3。遵循已有部署更新流程：仅分发 Web 镜像、`upgrade.sh`、`DEPLOY-zh-CN.md`、`SHA256SUMS.txt`，不分发数据库、`.env` 或连接凭据。

`upgrade.sh` 支持 Bash 4+、Python 3.6+、Docker Compose V2 与 docker-compose 1.29+。脚本从原容器标签识别项目名，支持从任意目录传入原部署目录：

```bash
bash /opt/cluster-monitor/cluster-monitor-upgrade-0.6.3-linux-amd64/upgrade.sh /opt/cluster-monitor/cluster-monitor-main
```

打包时从已合并的 main 获取源码，以完整提交号设置镜像标签和脚本修订号：

```bash
REVISION=$(git rev-parse HEAD)
docker build --platform linux/amd64 \
  --label org.opencontainers.image.version=0.6.3 \
  --label org.opencontainers.image.revision="$REVISION" \
  -t cluster-monitor:0.6.3 .
set -o pipefail
docker save cluster-monitor:0.6.3 | gzip -1 > cluster-monitor-web-0.6.3-linux-amd64.tar.gz
sed "s/RELEASE_COMMIT=__RELEASE_COMMIT__/RELEASE_COMMIT=$REVISION/" release/upgrade.sh > upgrade.sh
```

将镜像、渲染后的脚本和部署说明放入同一发布目录，用 `sha256sum` 生成前三个文件的摘要，再将四个文件一起打 ZIP。脚本必须使用 LF 换行；由 `.gitattributes` 保证源码格式。源脚本中的提交占位符不能直接在服务器运行。

更新脚本会先校验包，再识别原容器、备份并验证数据库、保留配置加密密钥、导入镜像、仅替换 Web。启动失败自动使用备份目录的 `rollback.sh` 恢复旧 Web；数据库不自动回写。

数据库查询、备份和验证使用已确认的原数据库容器 ID，通过 `docker exec` 执行。备份验证以 `docker cp` 传入私有临时文件，再运行 `pg_restore -l 文件路径`，避免旧 Docker 环境下 Compose exec 的标准输入连接重置。验证不恢复或改写数据库；临时文件在成功或失败时清理。失败日志包含阶段和备份目录；未校验的部分备份以 `.partial` 后缀保留，校验失败不会进入 Web 替换。

发布前需在隔离项目验证：项目名与目录名不一致、从包目录传参执行、已保存 PAT 保留、无加密密钥、常规/列表 environment、自定义服务名、数据库停止时拒绝更新、手动回退与健康失败自动回退。不得使用正式数据演练。
