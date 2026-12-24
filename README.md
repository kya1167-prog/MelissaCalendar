# 我们的挂历

马来西亚华人挂历（雪兰莪 / 吉隆坡），加上一本用密码加密的私人日记与行程。

- 网页代码放在**公开** repo `MelissaCalendar`（GitHub Pages）。
- 日记加密后放在**私有** repo `MelissaCalendar-data`。

## 上线步骤

### 1. 建两个 repo
在 <https://github.com/new>：

1. `MelissaCalendar`：选 **Public**，不要勾任何初始文件。
2. `MelissaCalendar-data`：选 **Private**，勾 **Add a README file**。

### 2. 上传网页
先到 GitHub → Settings → Emails 查看你的 `noreply` 邮箱，避免真实邮箱出现在公开记录里。然后在本文件夹执行（替换 `你的用户名`）：

```bash
git init -b main          # 已经是 git 仓库可跳过
git config user.name "你的用户名"
git config user.email "你的noreply邮箱"
git add .
git commit -m "挂历与日记网页"
git remote add origin https://github.com/你的用户名/MelissaCalendar.git
git push -u origin main
```

然后在 repo 的 **Settings → Pages**，Source 选 **Deploy from a branch**，分支选 `main`、文件夹 `/ (root)`。几分钟后网址是 `https://你的用户名.github.io/MelissaCalendar/`。

### 3. 建 token
<https://github.com/settings/personal-access-tokens/new>

- Repository access：**Only select repositories** → 只选 `MelissaCalendar-data`
- Permissions → Repository permissions → **Contents: Read and write**
- Expiration：按需要选。到期后要建新的，在网页按“重新设置此设备”再贴一次。

token 只贴在网页里，不要发给别人，也不要写进任何文件。

### 4. 第一次打开
在太太的手机打开网址，填用户名、repo 名、token，**由她自己设定密码**。
然后用浏览器的“添加到主屏幕”，以后像 App 一样打开。其他设备重复这一步，输入**同一个密码**。

## 让新设备只需输入密码（可选）
在已设置好的设备按“更多 → 生成 device.json”，把文件放到本文件夹根目录，`git add device.json`、`git commit`、`git push`。

这个文件是公开的：里面的 token 用密码加密，别人可以下载后离线猜密码，猜中就能读写日记。密码请用很长、难猜的（例如四个不相关的词）。改密码或换 token 后要重新生成；旧文件仍留在 git 历史里，所以同时要在 GitHub 删掉旧 token。

## 要记住的事
- **忘记密码就无法找回日记。** 偶尔用“更多 → 导出备份”，导出的文件没有加密。
- 10 分钟没操作会自动上锁。

## 每年更新假期（不用改代码）
官方公布下一年假期后，复制 `data/holidays-2027.json` 为 `data/holidays-2028.json`，改 `year`、`sources` 和日期：

- 公共假期：<https://www.kabinet.gov.my>（HKA 表）。表里不列补假，落在星期日的假期要自己加顺延的那天。
- 学校假期：<https://www.moe.gov.my>（Kalendar Akademik，看 Kumpulan B）。
- `regions`：`sgr` 雪兰莪，`kl` 吉隆坡。日期可能因观月调整的加 `"tentative": true`。

改完执行 `node --test`，再 `git add data`、`git commit`、`git push`。

## 本地预览
```bash
python -m http.server 8000
```
打开 <http://localhost:8000>。
