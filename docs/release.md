# 发布与发版清单

本仓库从 [liguobao/ds-harness-remote](https://github.com/liguobao/ds-harness-remote) 分叉，沿用 MIT 许可证。发布包名为 `@blue-soda/dsh-remote`。Cordis 实例名、设置命名空间、控制路由和命令行入口仍使用 `ds-harness-remote`。

## 准备版本

1. 同步根目录与 `packages/plugin` 下的两份 `package.json`、两份 `dsh-plugin.json` 和 `packages/plugin/src/version.ts`。浏览器扩展有独立版本；Android 客户端已于 0.6.3 移除。
2. 更新 [CHANGELOG](../CHANGELOG.md)、[GitHub Release 正文](../.github/release-notes.md) 和安装示例，明确写出实际测试的 DSH 标签。
3. 在仓库根目录运行下列检查。需要符合当前 DSH `engines` 的 Node（DSH 0.4.0-rc.2 为 `^24.22.3 || >=26.13.1`）和 pnpm 9.15.4。

```bash
pnpm install --frozen-lockfile
pnpm --filter './packages/**' -r build
pnpm -r check
pnpm -r test
NODE_ENV=production pnpm -r build
node scripts/verify-dsh-plugin.mjs
git diff --check
```

根包用于 DSH 的 GitHub 安装，安装时直接加载预构建入口。保留根 `index.js` 和 `packages/plugin/bin/ds-harness-remote.js`，将构建产生的 `packages/plugin/dist/index.js` 和 `packages/plugin/dist/client.github.js` 随源码提交。两份 `cordis.patch.yml` 必须一致。

## 本地打包与复核

```bash
out="$PWD/artifacts/release"
version=$(node -p "require('./packages/plugin/package.json').version")
mkdir -p "$out"
pnpm --dir packages/plugin pack --pack-destination "$out"
(cd apps/browser && zip -qr "$out/dsh-remote-browser-v$version.zip" manifest.json popup.html styles.css _locales media dist)
(cd "$out" && sha256sum "blue-soda-dsh-remote-$version.tgz" "dsh-remote-browser-v$version.zip" > SHA256SUMS.txt)
tar -tvzf "$out/blue-soda-dsh-remote-$version.tgz"
unzip -t "$out/dsh-remote-browser-v$version.zip"
```

检查压缩包内容，确认没有旧文件或 tar 硬链接条目。若存在硬链接，执行 `node scripts/break-hard-links.mjs packages/plugin`，再重新打包、校验和测试。用[双实例测试](development.md#双实例测试)安装本地 tgz，核对登录、状态流、工作区、会话读取和浏览器工作区（票据登录、Host 选择、DSH Web 代理、WebSocket 与上传）。

## 手动触发发布

先审阅并提交源码、两份预构建文件、锁文件与发布说明。检查远程仓库、待发布提交和版本号，确认 npm 的可信发布配置、GitHub Packages 写入权限以及目标版本可用。以下命令**触发公开发布**，示例采用 v0.6.4。

```bash
git tag -a v0.6.4 -m 'Remote 0.6.4'
git push origin refs/tags/v0.6.4
```

[Release 工作流](../.github/workflows/release.yml) 在标签对应的提交上重新构建。它将插件 tgz 发布到 npm，以仓库所有者的小写 scope 发布 GitHub Packages，并创建 GitHub Release，附上插件、浏览器扩展和校验和。Android 客户端已于 0.6.3 移除，发布工作流不再构建 APK。

任一步失败时，先核实各平台实际状态。工作流会跳过已存在的包版本，重新执行前需确认已发布的版本与目标内容一致。不要同时手动执行 npm 发布和推送标签。
