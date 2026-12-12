import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";

// Check the production HTML without client-side rendering or external requests.
const read = (path) => readFileSync(".next/server/app/" + path, "utf8");
const window = new Window({
  settings: {
    disableJavaScriptEvaluation: true,
    disableCSSFileLoading: true,
    disableJavaScriptFileLoading: true,
  },
});
const parser = new window.DOMParser();
const sitemap = parser.parseFromString(
  read("sitemap.xml.body"),
  "application/xml",
);
const urls = Array.from(
  sitemap.querySelectorAll("loc"),
  (node) => node.textContent,
);
const site = "https://ilyasakin.dev";
assert.ok(urls.includes(site + "/"));
assert.equal(new Set(urls).size, urls.length);
assert.ok(
  read("robots.txt.body").includes("Sitemap: " + site + "/sitemap.xml"),
);
assert.match(read("_not-found.html"), /<meta name="robots" content="noindex"/);
const titles = new Set();
const descriptions = new Set();
const linked = new Set();
for (const url of urls) {
  const { origin, pathname } = new URL(url);
  assert.equal(origin, site);
  const home = pathname === "/";
  const doc = parser.parseFromString(
    read((home ? "index" : pathname.slice(1)) + ".html"),
    "text/html",
  );
  function one(selector) {
    const nodes = doc.querySelectorAll(selector);
    assert.equal(nodes.length, 1, url + " " + selector);
    return nodes[0];
  }
  assert.equal(
    new URL(one('link[rel="canonical"]').getAttribute("href")).href,
    url,
  );
  assert.equal(new URL(one('meta[property="og:url"]').content).href, url);
  assert.equal(one('meta[name="twitter:card"]').content, "summary_large_image");
  assert.match(one('meta[property="og:image"]').content, /^https:\/\//);
  assert.ok(!doc.querySelector('meta[content*="noindex"]'), url);
  const title = one("title").textContent.trim();
  const description = one('meta[name="description"]').content.trim();
  assert.ok(title && !titles.has(title), url);
  assert.ok(description && !descriptions.has(description), url);
  titles.add(title);
  descriptions.add(description);
  const heading = one("h1").textContent;
  const schema = JSON.parse(
    one('script[type="application/ld+json"]').textContent,
  );
  if (home) {
    assert.ok(schema["@graph"].some((node) => node["@type"] === "ProfilePage"));
    for (const link of doc.querySelectorAll('a[href^="/blog/"]')) {
      linked.add(site + link.getAttribute("href"));
    }
  } else if (pathname.startsWith("/blog/")) {
    assert.equal(schema["@type"], "BlogPosting");
    assert.equal(schema.headline, heading);
    assert.equal(schema.url, url);
    assert.equal(schema.description, description);
    assert.equal(
      schema.datePublished,
      one("article header time").getAttribute("datetime"),
    );
  }
}
assert.deepEqual(
  linked,
  new Set(urls.filter((url) => url.startsWith(site + "/blog/"))),
);
await window.happyDOM.close();
console.log("SEO checks passed for", urls.length, "pages");
