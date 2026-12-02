"""Riyeser SEO agent - site audit tool.

Usage: python audit.py <built-site-folder> <out.json>
Checks every public page for the on-page basics search engines rank on.
Standard library only, so it runs anywhere (office PC, server, GitHub Actions).
"""
import json, os, re, sys
from collections import defaultdict
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse

SITE = "https://riyeser.com/"
PRIVATE = ("hq/", "team/", "sign/", "link/", "widget/", "status/")


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title = ""; self._in = None; self.meta = {}; self.links = []
        self.h1 = []; self.h2 = 0; self.imgs_no_alt = []; self.imgs = 0
        self.canonical = None; self.lang = None; self.ldjson = []; self.text = []
        self.hreflang = 0; self._skip = 0

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "html": self.lang = a.get("lang")
        elif tag == "title" and not self.title: self._in = "title"  # only the page title, not SVG <title> labels
        elif tag == "h1": self._in = "h1"; self.h1.append("")
        elif tag == "h2": self.h2 += 1
        elif tag == "meta":
            k = (a.get("name") or a.get("property") or "").lower()
            if k: self.meta[k] = a.get("content") or ""
        elif tag == "link":
            rel = (a.get("rel") or "").lower()
            if rel == "canonical": self.canonical = a.get("href")
            if rel == "alternate" and a.get("hreflang"): self.hreflang += 1
        elif tag == "a" and a.get("href"): self.links.append(a["href"])
        elif tag == "img":
            self.imgs += 1
            if not (a.get("alt") or "").strip() and a.get("alt") != "":
                self.imgs_no_alt.append(a.get("src"))
        elif tag == "script" and a.get("type") == "application/ld+json": self._in = "ld"; self.ldjson.append("")
        if tag in ("script", "style") and self._in != "ld": self._skip += 1

    def handle_endtag(self, tag):
        if tag in ("title", "h1") or (tag == "script" and self._in == "ld"): self._in = None
        if tag in ("script", "style") and self._skip: self._skip -= 1

    def handle_data(self, d):
        if self._in == "title": self.title += d
        elif self._in == "h1": self.h1[-1] += d
        elif self._in == "ld": self.ldjson[-1] += d
        if not self._skip: self.text.append(d)


def url_for(rel):
    rel = rel.replace(os.sep, "/")
    if rel.endswith("index.html"): rel = rel[: -len("index.html")]
    return SITE + rel


def main(root, out):
    files = {}
    for d, _, fs in os.walk(root):
        for f in fs:
            if f.endswith(".html"):
                rel = os.path.relpath(os.path.join(d, f), root).replace(os.sep, "/")
                if not rel.startswith(PRIVATE) and rel != "404.html":
                    files[rel] = os.path.join(d, f)
    sitemap = set(re.findall(r"<loc>(.*?)</loc>", open(os.path.join(root, "sitemap.xml")).read()))
    existing = set(files) | {r for r in os.popen(f"cd {root} && find . -type f").read().split()}
    existing = {e.lstrip("./") for e in existing}

    pages, titles, descs = {}, defaultdict(list), defaultdict(list)
    broken = defaultdict(list)
    for rel, path in sorted(files.items()):
        p = Page(); p.feed(open(path, encoding="utf-8", errors="replace").read())
        title = " ".join(p.title.split()); desc = p.meta.get("description", "").strip()
        words = len(" ".join(p.text).split())
        robots = p.meta.get("robots", "")
        types = []
        for blob in p.ldjson:
            try:
                j = json.loads(blob); items = j if isinstance(j, list) else j.get("@graph", [j])
                types += [i.get("@type") for i in items if isinstance(i, dict)]
            except Exception: types.append("INVALID")
        issues = []
        if not title: issues.append("no title")
        elif len(title) > 60: issues.append(f"title long ({len(title)})")
        elif len(title) < 25: issues.append(f"title short ({len(title)})")
        if not desc: issues.append("no meta description")
        elif len(desc) > 160: issues.append(f"description long ({len(desc)})")
        elif len(desc) < 70: issues.append(f"description short ({len(desc)})")
        if len(p.h1) != 1: issues.append(f"{len(p.h1)} h1 tags")
        if not p.canonical: issues.append("no canonical")
        if not p.lang: issues.append("no lang")
        if "og:title" not in p.meta: issues.append("no og:title")
        if "og:image" not in p.meta: issues.append("no og:image")
        if not types: issues.append("no structured data")
        if "INVALID" in types: issues.append("invalid JSON-LD")
        if p.imgs_no_alt: issues.append(f"{len(p.imgs_no_alt)} images without alt")
        if words < 300: issues.append(f"thin content ({words} words)")
        if "noindex" in robots: issues.append("noindex")
        u = url_for(rel)
        if u not in sitemap and "noindex" not in robots: issues.append("not in sitemap")
        for href in p.links:
            pu = urlparse(urljoin(u, href))
            if pu.netloc not in ("riyeser.com", "www.riyeser.com") or pu.scheme not in ("http", "https"): continue
            path_ = pu.path.lstrip("/")
            if path_.startswith(PRIVATE) or not path_: continue
            cand = [path_, path_ + "index.html", path_.rstrip("/") + "/index.html", path_ + ".html"]
            if not any(c in existing for c in cand): broken[rel].append(pu.path)
        titles[title].append(rel); descs[desc].append(rel)
        pages[rel] = dict(url=u, title=title, description=desc, h1=[" ".join(h.split()) for h in p.h1],
                          words=words, schema=types, canonical=p.canonical, issues=issues)

    dup_t = {t: r for t, r in titles.items() if t and len(r) > 1}
    dup_d = {d: r for d, r in descs.items() if d and len(r) > 1}
    missing_from_site = sorted(s for s in sitemap if not any(url_for(r) == s for r in files))
    counts = defaultdict(int)
    for pg in pages.values():
        for i in pg["issues"]: counts[re.sub(r" \(.*\)", "", i)] += 1
    report = dict(pages=pages, duplicate_titles=dup_t, duplicate_descriptions=dup_d,
                  broken_internal_links={k: sorted(set(v)) for k, v in broken.items()},
                  sitemap_urls_without_page=missing_from_site, issue_counts=dict(sorted(counts.items(), key=lambda x: -x[1])),
                  page_count=len(pages))
    json.dump(report, open(out, "w"), indent=1)
    print(json.dumps({k: report[k] for k in ("page_count", "issue_counts")}, indent=1))
    print("dup titles", len(dup_t), "dup descs", len(dup_d), "pages w/ broken links", len(broken),
          "sitemap orphans", len(missing_from_site))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
