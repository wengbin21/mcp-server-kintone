#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// ============================================================
// kintone MCP Server — by AS LINK (aslink.co)
// First MCP Server for kintone (cybozu.com)
// ============================================================

// --- Auth & HTTP helpers ---

function getBaseUrl() {
  const url = process.env.KINTONE_BASE_URL;
  if (!url) throw new Error("KINTONE_BASE_URL environment variable is required (e.g., https://example.cybozu.com)");
  return url.replace(/\/$/, ""); // trailing slash削除
}

function getApiToken() {
  const token = process.env.KINTONE_API_TOKEN;
  if (!token) throw new Error("KINTONE_API_TOKEN environment variable is required");
  return token;
}

async function kintoneRequest(path, options = {}) {
  const baseUrl = getBaseUrl();
  const token = getApiToken();
  const url = `${baseUrl}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      "X-Cybozu-API-Token": token,
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`kintone API ${res.status}: ${body}`);
  }
  return res.json();
}

async function kintoneGet(path) {
  return kintoneRequest(path);
}

async function kintonePost(path, body) {
  return kintoneRequest(path, { method: "POST", body: JSON.stringify(body) });
}

async function kintonePut(path, body) {
  return kintoneRequest(path, { method: "PUT", body: JSON.stringify(body) });
}

async function kintoneDelete(path, body) {
  return kintoneRequest(path, { method: "DELETE", body: JSON.stringify(body) });
}

// --- MCP Server ---

const server = new McpServer({
  name: "kintone",
  version: "0.1.0",
});

// ==================== レコード操作 ====================

server.tool(
  "get_record",
  "レコード1件を取得",
  {
    app: z.number().describe("アプリID"),
    id: z.number().describe("レコードID"),
  },
  async ({ app, id }) => {
    const data = await kintoneGet(`/k/v1/record.json?app=${app}&id=${id}`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "list_records",
  "レコード一覧を取得（クエリ対応）",
  {
    app: z.number().describe("アプリID"),
    query: z.string().optional().describe("クエリ文字列（例: $id > 100 order by $id asc limit 100）"),
    fields: z.array(z.string()).optional().describe("取得するフィールドコード配列"),
    totalCount: z.boolean().optional().describe("全件数を取得するか（デフォルト: false）"),
  },
  async ({ app, query, fields, totalCount }) => {
    const params = new URLSearchParams({ app: String(app) });
    if (query) params.set("query", query);
    if (fields) params.set("fields", JSON.stringify(fields));
    if (totalCount) params.set("totalCount", "true");
    const data = await kintoneGet(`/k/v1/records.json?${params}`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "create_record",
  "レコードを作成",
  {
    app: z.number().describe("アプリID"),
    record: z.record(z.any()).describe("レコードデータ（フィールドコード: {value: ...}形式）"),
  },
  async ({ app, record }) => {
    const data = await kintonePost("/k/v1/record.json", { app, record });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "update_record",
  "レコードを更新",
  {
    app: z.number().describe("アプリID"),
    id: z.number().describe("レコードID"),
    record: z.record(z.any()).describe("更新するフィールドデータ"),
    revision: z.number().optional().describe("リビジョン番号（楽観ロック）"),
  },
  async ({ app, id, record, revision }) => {
    const body = { app, id, record };
    if (revision !== undefined) body.revision = revision;
    const data = await kintonePut("/k/v1/record.json", body);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "delete_records",
  "レコードを削除（複数可）",
  {
    app: z.number().describe("アプリID"),
    ids: z.array(z.number()).describe("削除するレコードID配列"),
    revisions: z.array(z.number()).optional().describe("リビジョン配列（楽観ロック）"),
  },
  async ({ app, ids, revisions }) => {
    const body = { app, ids };
    if (revisions) body.revisions = revisions;
    const data = await kintoneDelete("/k/v1/records.json", body);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// ==================== アプリ操作 ====================

server.tool(
  "get_app",
  "アプリ情報を取得",
  {
    id: z.number().describe("アプリID"),
  },
  async ({ id }) => {
    const data = await kintoneGet(`/k/v1/app.json?id=${id}`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "list_apps",
  "アプリ一覧を取得",
  {
    ids: z.array(z.number()).optional().describe("取得するアプリID配列"),
    codes: z.array(z.string()).optional().describe("アプリコード配列"),
    name: z.string().optional().describe("アプリ名（部分一致）"),
    spaceIds: z.array(z.number()).optional().describe("スペースID配列"),
    limit: z.number().optional().describe("取得件数（デフォルト: 100, 最大: 100）"),
    offset: z.number().optional().describe("オフセット"),
  },
  async (params) => {
    const qs = new URLSearchParams();
    if (params.ids) qs.set("ids", JSON.stringify(params.ids));
    if (params.codes) qs.set("codes", JSON.stringify(params.codes));
    if (params.name) qs.set("name", params.name);
    if (params.spaceIds) qs.set("spaceIds", JSON.stringify(params.spaceIds));
    if (params.limit) qs.set("limit", String(params.limit));
    if (params.offset) qs.set("offset", String(params.offset));
    const data = await kintoneGet(`/k/v1/apps.json?${qs}`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "get_form_fields",
  "フォームフィールド一覧を取得",
  {
    app: z.number().describe("アプリID"),
    lang: z.enum(["ja", "en", "zh", "user", "default"]).optional().describe("言語設定"),
  },
  async ({ app, lang }) => {
    const params = new URLSearchParams({ app: String(app) });
    if (lang) params.set("lang", lang);
    const data = await kintoneGet(`/k/v1/app/form/fields.json?${params}`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "get_form_layout",
  "フォームレイアウトを取得",
  {
    app: z.number().describe("アプリID"),
  },
  async ({ app }) => {
    const data = await kintoneGet(`/k/v1/app/form/layout.json?app=${app}`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// ==================== スペース ====================

server.tool(
  "get_space",
  "スペース情報を取得",
  {
    id: z.number().describe("スペースID"),
  },
  async ({ id }) => {
    const data = await kintoneGet(`/k/v1/space.json?id=${id}`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// ==================== ファイル ====================

server.tool(
  "upload_file",
  "ファイルをアップロード（Base64）",
  {
    filename: z.string().describe("ファイル名"),
    contentBase64: z.string().describe("Base64エンコードされたファイル内容"),
  },
  async ({ filename, contentBase64 }) => {
    // kintoneのファイルアップロードはmultipart/form-data形式が必要
    // ここでは簡略化のためエラーメッセージを返す
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              error:
                "File upload requires multipart/form-data. Use kintone REST API client library or curl directly.",
              hint: `curl -X POST '${getBaseUrl()}/k/v1/file.json' -H 'X-Cybozu-API-Token: ${getApiToken()}' -F 'file=@${filename}'`,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

server.tool(
  "download_file",
  "ファイルをダウンロード",
  {
    fileKey: z.string().describe("ファイルキー"),
  },
  async ({ fileKey }) => {
    const data = await kintoneGet(`/k/v1/file.json?fileKey=${fileKey}`);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              message: "File download initiated",
              fileKey,
              hint: "Binary data cannot be returned via MCP text protocol. Use direct API call.",
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

// ==================== コメント ====================

server.tool(
  "list_comments",
  "コメント一覧を取得",
  {
    app: z.number().describe("アプリID"),
    record: z.number().describe("レコードID"),
    order: z.enum(["asc", "desc"]).optional().describe("並び順（デフォルト: asc）"),
    offset: z.number().optional().describe("オフセット"),
    limit: z.number().optional().describe("取得件数（デフォルト: 10, 最大: 10）"),
  },
  async ({ app, record, order, offset, limit }) => {
    const params = new URLSearchParams({
      app: String(app),
      record: String(record),
    });
    if (order) params.set("order", order);
    if (offset) params.set("offset", String(offset));
    if (limit) params.set("limit", String(limit));
    const data = await kintoneGet(`/k/v1/record/comments.json?${params}`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "add_comment",
  "コメントを追加",
  {
    app: z.number().describe("アプリID"),
    record: z.number().describe("レコードID"),
    text: z.string().describe("コメント本文"),
    mentions: z
      .array(
        z.object({
          code: z.string().describe("ユーザーコード"),
          type: z.enum(["USER", "GROUP", "ORGANIZATION"]).describe("メンションタイプ"),
        })
      )
      .optional()
      .describe("メンション"),
  },
  async ({ app, record, text, mentions }) => {
    const body = {
      app,
      record,
      comment: { text, mentions: mentions || [] },
    };
    const data = await kintonePost("/k/v1/record/comment.json", body);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// ==================== ステータス ====================

server.tool(
  "update_status",
  "レコードのステータスを更新",
  {
    app: z.number().describe("アプリID"),
    id: z.number().describe("レコードID"),
    action: z.string().describe("アクション名"),
    assignee: z.string().optional().describe("次の作業者（ログインユーザー名）"),
    revision: z.number().optional().describe("リビジョン番号"),
  },
  async ({ app, id, action, assignee, revision }) => {
    const body = { app, id, action };
    if (assignee) body.assignee = assignee;
    if (revision !== undefined) body.revision = revision;
    const data = await kintonePut("/k/v1/record/status.json", body);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

// ==================== Start Server ====================

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("kintone MCP Server running on stdio");
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
