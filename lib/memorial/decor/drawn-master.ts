/** COR-01, tests only — the Master an `<img>` draws: its picture's last `<source>` (DecorPicture), else its own `src`. */
export function drawnMaster(img: Element): string | null {
  const picture = img.parentElement?.closest("picture");
  return picture ? picture.querySelector("source:last-of-type")!.getAttribute("srcset") : img.getAttribute("src");
}
