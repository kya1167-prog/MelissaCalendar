// GitHub Contents API 的最小封装。
import { toBase64, fromBase64 } from './crypto.js';

export class ConflictError extends Error {
  constructor() {
    super('另一台设备已经改过这一天。请先复制你刚写的内容，再按“重新载入”。');
    this.name = 'ConflictError';
  }
}

/** 去掉复制时常混进来的空格、换行和零宽字符；其他非英文字符直接指出。 */
export function cleanToken(text) {
  const token = String(text).replace(/[\s\u200B-\u200F\u2028-\u202E\u2060-\u2064\uFEFF]/g, '');
  if (!/^[\x21-\x7E]+$/.test(token)) {
    throw new Error('token 里有中文、全角或其他不该有的字符，请回 GitHub 重新复制');
  }
  return token;
}

export class GitHubClient {
  constructor({ owner, repo, token, fetchImpl = (...args) => fetch(...args) }) {
    this.base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    this.token = cleanToken(token);
    this.fetch = fetchImpl;
  }

  async request(path, options = {}) {
    let response;
    try {
      response = await this.fetch(this.base + path, {
        ...options,
        cache: 'no-store',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${this.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
        },
      });
    } catch {
      throw new Error('连不上 GitHub，请检查网络');
    }
    if (response.status === 401) throw new Error('GitHub token 无效或已过期，请“重新设置此设备”');
    if (response.status === 403 || response.status === 429) {
      throw new Error('GitHub 拒绝请求：token 权限不足（需要 Contents 读写），或请求太频繁');
    }
    return response;
  }

  /** 确认 token 读得到这个 repo，而且它是私有的。 */
  async checkRepo() {
    const response = await this.request('');
    if (!response.ok) throw new Error('找不到这个 repo，请检查用户名、repo 名和 token 权限');
    const info = await response.json();
    if (!info.private) throw new Error('这个 repo 是公开的。日记必须放在私有 (Private) repo');
  }

  /** 文件不存在时返回 null */
  async getFile(path) {
    const response = await this.request(`/contents/${path}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`读取失败 (${response.status})`);
    const body = await response.json();
    const text = new TextDecoder().decode(fromBase64(body.content.replace(/\s/g, '')));
    return { text, sha: body.sha };
  }

  async putFile(path, text, sha) {
    const response = await this.request(`/contents/${path}`, {
      method: 'PUT',
      body: JSON.stringify({
        message: `update ${path}`,
        content: toBase64(new TextEncoder().encode(text)),
        ...(sha ? { sha } : {}),
      }),
    });
    // 409：sha 过期；422：文件已存在但没带 sha
    if (response.status === 409 || response.status === 422) throw new ConflictError();
    if (!response.ok) throw new Error(`保存失败 (${response.status})`);
    return (await response.json()).content.sha;
  }

  async listDir(path) {
    const response = await this.request(`/contents/${path}`);
    if (response.status === 404) return [];
    if (!response.ok) throw new Error(`读取失败 (${response.status})`);
    return (await response.json()).map((entry) => entry.name);
  }
}
