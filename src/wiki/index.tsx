import o9n from "o9n";

const wikiBase = new URL(
  (process.env.PUBLIC_URL || "").replace(/\/$/, "") + "/",
  window.location.origin
);
const pathname = window.location.pathname;
const route = (relative: string) => new URL(relative, wikiBase).pathname;
const ownPreview = pathname === route("preview.html");
const [scene, variant] = window.location.hash.slice(1).split("/");

if (ownPreview && scene === "clients") {
  const suffix = variant === "html" || variant === "terminal" ? variant + "/" : "";
  const target = new URL("../" + suffix, wikiBase);
  target.search = window.location.search;
  target.searchParams.delete("renderer");
  target.searchParams.set("preview", "");
  window.location.replace(target.href);
} else if (
  ownPreview ||
  ["../preview.html", "../html/preview.html", "../terminal/preview.html"].some(
    (relative) => route(relative) === pathname
  )
) {
  o9n.install();
  void import("./preview");
} else if (
  pathname === route("interface-preview.html") ||
  pathname === route("../interface-preview.html")
) {
  void import("./interface");
} else {
  document.body.className = "App Wiki";
  void import("./App");
}
