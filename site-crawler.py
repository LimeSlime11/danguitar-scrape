import json
import os
import time
from urllib.parse import urljoin, urlparse, parse_qs

from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright


BASE_URL = "https://www.danguitar.dk"
OUTPUT_FILE = "products.json"

visited_categories = set()
products = {}


SELECTORS = {
    "nav_categories": "nav a[href], .menu a[href]",
    "subcategory_links": ".child__link[href]",
    "product_links": "a.link[href]",
    "next_page": ".pagination__nav--next",

    "product_name": "h1",
    "price": ".price",
    "description": ".description, .product-description",

    "breadcrumbs": ".breadcrumb a, .breadcrumbs a",

    "stock": """
        .stock,
        .availability,
        .product-stock,
        .delivery
    """,

    "images": """
        img[src]
    """
}


def normalize_url(url):
    parsed = urlparse(url)

    clean = f"{parsed.scheme}://{parsed.netloc}{parsed.path}"

    query = parse_qs(parsed.query)

    if "p" in query:
        clean += f"?p={query['p'][0]}"

    return clean

def normalize_product_url(url):
    parsed = urlparse(url)

    clean = f"{parsed.scheme}://{parsed.netloc}{parsed.path}"

    if clean.startswith("://"):
        clean = BASE_URL + parsed.path

    return clean


def get_html(page, url):
    print("Loading:", url)

    page.goto(url, wait_until="networkidle")
    time.sleep(1)

    return page.content()


def discover_categories(page):
    html = get_html(page, BASE_URL)
    soup = BeautifulSoup(html, "html.parser")

    found = set()

    for link in soup.select(SELECTORS["nav_categories"]):
        href = link.get("href")

        if not href:
            continue

        full = urljoin(BASE_URL, href)

        if not full.startswith(BASE_URL):
            continue

        # crude category filtering
        if any(
            x in full.lower()
            for x in [
                "/musikinstrumenter",
                "/lyd-og-lys",
                "/scene",
                "/dj"
            ]
        ):
            found.add(normalize_url(full))

    return list(found)


def scrape_category(page, url):
    url = normalize_url(url)

    if url in visited_categories:
        return

    visited_categories.add(url)

    html = get_html(page, url)
    soup = BeautifulSoup(html, "html.parser")

    print("Category:", url)

    # ----------------------
    # Subcategories
    # ----------------------

    for link in soup.select(
        SELECTORS["subcategory_links"]
    ):
        href = link.get("href")

        if href:
            scrape_category(
                page,
                urljoin(BASE_URL, href)
            )

    # ----------------------
    # Product cards
    # ----------------------

    for card in soup.select(".product"):

        link_el = card.select_one(
            "a.link[href]"
        )

        if not link_el:
            continue

        href = link_el.get("href")

        if not href:
            continue

        full_url = urljoin(
            BASE_URL,
            href
        )

        normalized = normalize_product_url(
            full_url
        )

        # Create product entry
        if normalized not in products:
            products[normalized] = {
                "url": normalized,
                "name": "",
                "price": "",
                "description": "",
                "breadcrumbs": [url],
                "images": [],
                "variants": [],
                "in_stock": True
            }

        product = products[normalized]

        # ----- name -----

        name_el = card.select_one(
            "h3.name"
        )

        if name_el:
            product["name"] = name_el.get_text(
                " ",
                strip=True
            )

        # ----- price -----

        price_el = card.select_one(".price")

        if price_el:
            product["price"] = price_el.get_text(
                " ",
                strip=True
            )

        # ----- description -----

        desc_el = card.select_one(
            ".description"
        )

        if desc_el:
            product["description"] = (
                desc_el.get_text(
                    " ",
                    strip=True
                )
            )

        # ----- image -----

        # ----- image -----

        img = card.select_one("img")

        if img:
            src = (
                img.get("data-src")
                or img.get("data-original")
                or img.get("data-lazy")
                or img.get("data-srcset")
                or img.get("srcset")
                or img.get("src")
            )

            if src:
                # srcset can contain multiple images like:
                # image-small.jpg 320w, image-large.jpg 800w
                # This picks the last/largest one.
                if "," in src:
                    src = src.split(",")[-1].strip().split(" ")[0]
                else:
                    src = src.strip().split(" ")[0]

                # Ignore base64 placeholders
                if not src.startswith("data:image"):
                    src = urljoin(BASE_URL, src)

                    if src not in product["images"]:
                        product["images"].append(src)

        # ----- variants -----

        parsed = urlparse(full_url)

        variant = parse_qs(
            parsed.query
        ).get("c", [None])[0]

        if variant:
            existing = {
                v["variant_id"]
                for v in product["variants"]
            }

            if variant not in existing:
                product["variants"].append(
                    {
                        "variant_id": variant,
                        "url": full_url
                    }
                )


        # ----------------------
        # Pagination
        # ----------------------

        page_links = []

        for a in soup.select(".dropdown__pages a[href]"):

            href = a.get("href")

            if not href:
                continue

            full = urljoin(BASE_URL, href)

            normalized = normalize_url(full)

            if normalized not in page_links:
                page_links.append(normalized)

                # scrape all discovered pages
                for page_url in page_links:

                    if page_url not in visited_categories:

                        scrape_category(
                            page,
                            page_url
                        )


def extract_text(el):
    if not el:
        return ""
    return el.get_text(
        " ",
        strip=True
    )


def load_previous():
    """
    Loads previous products.json
    Supports both old and new formats.
    """

    if not os.path.exists(OUTPUT_FILE):
        return {}

    with open(
        OUTPUT_FILE,
        "r",
        encoding="utf-8"
    ) as f:
        old = json.load(f)

    # NEW FORMAT
    if isinstance(old, dict):
        product_list = old.get("products", [])

    # OLD FORMAT
    elif isinstance(old, list):
        product_list = old

    else:
        return {}

    return {
        p["url"]: p
        for p in product_list
        if "url" in p
    }


def diff_products(old, new):
    added = []
    updated = []
    removed = []

    old_urls = set(old.keys())
    new_urls = set(new.keys())

    for url in new_urls - old_urls:
        added.append(url)

    for url in old_urls - new_urls:
        removed.append(url)

    for url in new_urls & old_urls:
        if new[url] != old[url]:
            updated.append(url)

    return added, updated, removed


def main():
    old_products = load_previous()

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True
        )

        page = browser.new_page()

        categories = discover_categories(
            page
        )

        print(
            "Found categories:",
            len(categories)
        )

        for cat in categories:
            scrape_category(
                page,
                cat
            )

        browser.close()

    added, updated, removed = diff_products(
        old_products,
        products
    )

    output = {
        "generated_at": time.strftime(
            "%Y-%m-%d %H:%M:%S"
        ),
        "total_products": len(products),
        "changes": {
            "added": added,
            "updated": updated,
            "removed": removed
        },
        "products": list(
            products.values()
        )
    }

    with open(
        OUTPUT_FILE,
        "w",
        encoding="utf-8"
    ) as f:
        json.dump(
            output,
            f,
            ensure_ascii=False,
            indent=2
        )

    print()
    print(
        f"Products: {len(products)}"
    )
    print(
        f"Added: {len(added)}"
    )
    print(
        f"Updated: {len(updated)}"
    )
    print(
        f"Removed: {len(removed)}"
    )
    print(
        "Saved to products.json"
    )


if __name__ == "__main__":
    main()