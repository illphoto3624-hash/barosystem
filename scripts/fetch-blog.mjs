// 네이버 블로그 최근 글을 가져와 홈페이지 "블로그 소식" 칸에 쓸 자료를 만든다.
//
//   node scripts/fetch-blog.mjs
//
// 만드는 것
//   data/blog-posts.js    글 6개의 제목·날짜·주소·사진 경로 (index.html 이 읽음)
//   images/blog/*.jpg     글 대표 사진 (네이버 사진은 다른 사이트에서 바로 띄우면 막힐 수 있어 내려받아 둠)
//
// 가져오기에 실패하면 기존 자료를 그대로 두고 오류로 끝난다. 홈페이지가 빈 칸이 되지 않게 하기 위해서다.
// 별도 설치 없이 Node.js 18 이상만 있으면 된다.

import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BLOG_ID = "illphoto";
const COUNT = 6;
const RSS_URL = `https://rss.blog.naver.com/${BLOG_ID}.xml`;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataFile = path.join(root, "data", "blog-posts.js");
const imageDir = path.join(root, "images", "blog");

function decode(s = "") {
  return s
    .replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&amp;/g, "&")
    .trim();
}

function tag(xml, name) {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1].trim()) : "";
}

// 한국 시간 기준 YYYY.MM.DD
function koreanDate(pubDate) {
  const d = new Date(pubDate);
  if (isNaN(d)) return "";
  const k = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, "0");
  return `${k.getUTCFullYear()}.${p(k.getUTCMonth() + 1)}.${p(k.getUTCDate())}`;
}

async function getText(url) {
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (homepage blog fetcher)" } });
  if (!res.ok) throw new Error(`${url} 응답 ${res.status}`);
  return res.text();
}

async function download(url, file) {
  const res = await fetch(url, { headers: { Referer: "https://blog.naver.com/", "User-Agent": "Mozilla/5.0" } });
  if (!res.ok) throw new Error(`사진 응답 ${res.status}`);
  const type = res.headers.get("content-type") || "";
  if (!type.startsWith("image/")) throw new Error(`사진이 아님 (${type})`);
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
}

async function main() {
  const xml = await getText(RSS_URL);
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);
  if (items.length === 0) throw new Error("RSS 에 글이 없음");

  await mkdir(imageDir, { recursive: true });
  await mkdir(path.dirname(dataFile), { recursive: true });

  const posts = [];
  for (const item of items.slice(0, COUNT)) {
    const guid = tag(item, "guid") || tag(item, "link");
    const id = (guid.match(/(\d{6,})/) || [])[1];
    if (!id) continue;
    const post = {
      title: tag(item, "title"),
      date: koreanDate(tag(item, "pubDate")),
      url: `https://blog.naver.com/${BLOG_ID}/${id}`,
      image: null,
    };
    // 본문 요약 안의 첫 사진을 대표 사진으로 쓴다 (본문 글은 홈페이지에 싣지 않음)
    const desc = tag(item, "description");
    const img = (desc.match(/<img[^>]+src="([^"]+)"/) || [])[1];
    if (img) {
      const big = img.replace(/\?type=[^&"]*/, "") + "?type=w2";
      const file = path.join(imageDir, `${id}.jpg`);
      try {
        await download(big, file);
        post.image = `images/blog/${id}.jpg`;
      } catch (e) {
        try { await download(img, file); post.image = `images/blog/${id}.jpg`; }
        catch (e2) { console.warn(`사진 못 받음: ${post.title} (${e2.message})`); }
      }
    }
    posts.push(post);
  }

  // 지금 목록에 없는 옛 사진은 지운다
  const keep = new Set(posts.filter((p) => p.image).map((p) => path.basename(p.image)));
  for (const f of await readdir(imageDir)) {
    if (!keep.has(f)) await rm(path.join(imageDir, f));
  }

  const body =
    "// scripts/fetch-blog.mjs 가 자동으로 만드는 파일입니다. 손으로 고치지 마세요.\n" +
    `window.BLOG_POSTS = ${JSON.stringify(posts, null, 2)};\n`;
  await writeFile(dataFile, body, "utf8");

  console.log(`블로그 글 ${posts.length}개 저장`);
  for (const p of posts) console.log(`- ${p.date} ${p.title}${p.image ? "" : " (사진 없음)"}`);
}

main().catch((e) => {
  console.error("블로그 가져오기 실패:", e.message);
  process.exit(1);
});
