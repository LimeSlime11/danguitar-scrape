import json
import os
import re
import time
from urllib.parse import urljoin, urlparse, parse_qs

from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright


BASE_URL = "https://www.danguitar.dk"
OUTPUT_FILE = "products.json"
META_FILE = "scrape-meta.json"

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
    """
    Normalize category URLs while preserving the page number.

    Category pagination uses ?p=2, ?p=3, etc.
    Other query params are ignored to avoid duplicate crawls.
    """

    parsed = urlparse(url)
    clean = f"{parsed.scheme}://{parsed.netloc}{parsed.path}"

    query = parse_qs(parsed.query)

    if "p" in query:
        clean += f"?p={query['p'][0]}"

    return clean


def normalize_product_url(url):
    """
    Normalize product URLs by removing query params.

    DanGuitar uses ?c=... for color/variant choices.
    Removing query params lets variants merge into one product.
    """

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


def extract_text(el):
    """
    Safe text extraction.

    Returns empty string instead of crashing if the element is missing.
    """

    if not el:
        return ""

    return el.get_text(" ", strip=True)


def extract_prices(card):
    """
    Extract normal/sale prices from a product card.

    Returns:
    {
        "price": "1.299,00 DKK",
        "old_price": "1.599,00 DKK",
        "on_sale": True
    }

    If only one price is found, old_price stays empty and on_sale is false.
    """

    price_container = card.select_one(".price")

    result = {
        "price": "",
        "old_price": "",
        "on_sale": False
    }

    if not price_container:
        return result

    full_text = price_container.get_text(" ", strip=True)

    # Danish price examples:
    # 999,00 DKK
    # 1.599,00 DKK
    # 12.999,00 DKK
    prices = re.findall(
        r"\d{1,3}(?:\.\d{3})*,\d{2}\s*DKK",
        full_text
    )

    # Remove duplicates while keeping order.
    unique_prices = []

    for price in prices:
        if price not in unique_prices:
            unique_prices.append(price)

    if len(unique_prices) == 1:
        result["price"] = unique_prices[0]

    elif len(unique_prices) >= 2:
        # On DanGuitar-style cards, old price is normally first,
        # current sale price is normally last.
        result["old_price"] = unique_prices[0]
        result["price"] = unique_prices[-1]
        result["on_sale"] = True

    else:
        # Fallback for unexpected layouts.
        result["price"] = full_text

    return result


def discover_categories(page):
    """
    Scrape homepage navigation and return likely category URLs.
    """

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
    """
    Scrape one category/listing page.

    This does NOT visit every product page.
    It only reads product cards from category pages, plus subcategories
    and pagination links.
    """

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

    for link in soup.select(SELECTORS["subcategory_links"]):
        href = link.get("href")

        if href:
            scrape_category(page, urljoin(BASE_URL, href))

    # ----------------------
    # Product cards
    # ----------------------

    for card in soup.select(".product"):
        link_el = card.select_one("a.link[href]")

        if not link_el:
            continue

        href = link_el.get("href")

        if not href:
            continue

        full_url = urljoin(BASE_URL, href)
        normalized = normalize_product_url(full_url)

        if normalized not in products:
            products[normalized] = {
                "url": normalized,
                "name": "",
                "price": "",
                "old_price": "",
                "on_sale": False,
                "description": "",
                "breadcrumbs": [url],
                "images": [],
                "variants": [],
                "in_stock": True
            }

        product = products[normalized]

        # ----- name -----

        name_el = card.select_one("h3.name")

        if name_el:
            product["name"] = name_el.get_text(" ", strip=True)

        # ----- price / sale price -----

        price_data = extract_prices(card)

        product["price"] = price_data["price"]
        product["old_price"] = price_data["old_price"]
        product["on_sale"] = price_data["on_sale"]

        # ----- description -----

        desc_el = card.select_one(".description")

        if desc_el:
            product["description"] = desc_el.get_text(" ", strip=True)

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
                # srcset can contain multiple images:
                # image-small.jpg 320w, image-large.jpg 800w
                # This picks the last/largest one.
                if "," in src:
                    src = src.split(",")[-1].strip().split(" ")[0]
                else:
                    src = src.strip().split(" ")[0]

                # Ignore lazyload base64 placeholders.
                if not src.startswith("data:image"):
                    src = urljoin(BASE_URL, src)

                    if src not in product["images"]:
                        product["images"].append(src)

        # ----- variants -----

        parsed = urlparse(full_url)
        variant = parse_qs(parsed.query).get("c", [None])[0]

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
    # DanGuitar exposes all page links inside .dropdown__pages.
    # This is safer than blindly clicking "next".

    page_links = []

    for a in soup.select(".dropdown__pages a[href]"):
        href = a.get("href")

        if not href:
            continue

        full = urljoin(BASE_URL, href)
        normalized = normalize_url(full)

        if normalized not in page_links:
            page_links.append(normalized)

    for page_url in page_links:
        if page_url not in visited_categories:
            scrape_category(page, page_url)


def load_previous():
    """
    Load previous products.json if it exists.

    Supports both old format:
    [
      {...}
    ]

    and new format:
    {
      "products": [...]
    }
    """

    if not os.path.exists(OUTPUT_FILE):
        return {}

    with open(OUTPUT_FILE, "r", encoding="utf-8") as f:
        old = json.load(f)

    if isinstance(old, dict):
        product_list = old.get("products", [])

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
        browser = p.chromium.launch(headless=True)
        page = browser.new_page()

        categories = discover_categories(page)

        print("Found categories:", len(categories))

        for cat in categories:
            scrape_category(page, cat)

        browser.close()

    added, updated, removed = diff_products(old_products, products)

    output = {
        "generated_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "total_products": len(products),
        "changes": {
            "added": added,
            "updated": updated,
            "removed": removed
        },
        "products": list(products.values())
    }

    with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
        json.dump(
            output,
            f,
            ensure_ascii=False,
            indent=2
        )

    print()
    print(f"Products: {len(products)}")
    print(f"Added: {len(added)}")
    print(f"Updated: {len(updated)}")
    print(f"Removed: {len(removed)}")
    print("Saved to products.json")

    with open(META_FILE, "w", encoding="utf-8") as f:
        json.dump(
            {
                "last_scraped_at": time.strftime("%Y-%m-%d %H:%M:%S"),
                "source": BASE_URL,
                "output_file": OUTPUT_FILE,
                "total_products": len(products),
                "total_categories_visited": len(visited_categories)
            },
            f,
            ensure_ascii=False,
            indent=2
        )


if __name__ == "__main__":
    main()
