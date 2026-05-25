const DATA_URL = "../products.json";

const MISC_CATEGORY = "Defect / Misc.";
const MISC_CATEGORY_SLUG = "defect-misc";
const HIDE_MISC_FROM_ALL = true;

const state = {
  products: [],
  categories: [],
  query: "",
  sort: "name-asc",
};

const app = document.querySelector("#app");
const searchInput = document.querySelector("#searchInput");
const searchForm = document.querySelector("#searchForm");
const mainMenu = document.querySelector("#mainMenu");
const menuButton = document.querySelector("#menuButton");

function slugify(value) {
  return (
    String(value || "")
      .toLowerCase()
      .trim()
      .replace(/https?:\/\/[^/]+/g, "")
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "") || "uncategorized"
  );
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function isDefectProduct(product) {
  const name = String(product.name || "")
    .trim()
    .toLowerCase();

  return (
    !name ||
    name === "unnamed product" ||
    name === "undefined" ||
    name === "null"
  );
}

function getProductId(product) {
  return slugify(product.url || product.name);
}

function getImage(product) {
  const images = Array.isArray(product.images) ? product.images : [];

  return images.find((src) => src && !src.startsWith("data:image")) || "";
}

function prettyFromUrl(value) {
  const clean = String(value || "")
    .split("?")[0]
    .split("/")
    .filter(Boolean)
    .pop();

  return clean ? clean.replaceAll("-", " ") : "Uncategorized";
}

function getBestCategory(product) {
  if (isDefectProduct(product)) {
    return MISC_CATEGORY;
  }

  const crumbs = Array.isArray(product.breadcrumbs) ? product.breadcrumbs : [];

  if (!crumbs.length) {
    return "Uncategorized";
  }

  return prettyFromUrl(crumbs[crumbs.length - 1]);
}

function getDepartment(product) {
  const text = [
    product.name,
    product.description,
    product.url,
    ...(Array.isArray(product.breadcrumbs) ? product.breadcrumbs : []),
  ]
    .join(" ")
    .toLowerCase();

  if (
    text.includes("hifi") ||
    text.includes("hi-fi") ||
    text.includes("pladespiller") ||
    text.includes("højttaler") ||
    text.includes("forstærker")
  ) {
    return "hi-fi";
  }

  if (
    text.includes("pa") ||
    text.includes("mikrofon") ||
    text.includes("mixer") ||
    text.includes("audio-interface") ||
    text.includes("lydudstyr")
  ) {
    return "pa-lydudstyr";
  }

  if (text.includes("brugt")) {
    return "brugt";
  }

  if (
    text.includes("guitar") ||
    text.includes("bas") ||
    text.includes("trommer") ||
    text.includes("violin") ||
    text.includes("keyboard") ||
    text.includes("saxofon") ||
    text.includes("fløjte")
  ) {
    return "musikinstrumenter";
  }

  return "alle";
}

function departmentTitle(slug) {
  const titles = {
    "hi-fi": "HI-FI",
    musikinstrumenter: "Musikinstrumenter",
    "pa-lydudstyr": "PA & Lydudstyr",
    brugt: "Brugt",
  };

  return titles[slug] || "Produkter";
}

function getCategorySlug(categoryName) {
  if (categoryName === MISC_CATEGORY) {
    return MISC_CATEGORY_SLUG;
  }

  return slugify(categoryName);
}

function getCurrentPrice(product) {
  return product.price || "";
}

function getOldPrice(product) {
  return product.old_price || "";
}

function isOnSale(product) {
  return Boolean(product.on_sale && getOldPrice(product));
}

function priceHtml(product, { detail = false } = {}) {
  const currentPrice = getCurrentPrice(product);
  const oldPrice = getOldPrice(product);
  const onSale = isOnSale(product);

  return `
    <span class="${detail ? "detail-price" : "price-block"}">
      ${onSale ? `<span class="old-price">${escapeHtml(oldPrice)}</span>` : ""}

      <span class="price ${onSale ? "sale-price" : ""}">
        ${escapeHtml(currentPrice || "Kontakt os")}
      </span>

      ${onSale ? `<span class="sale-badge">Tilbud</span>` : ""}
    </span>
  `;
}

function parsePrice(price) {
  const number = String(price || "")
    .replace(/[^\d,.-]/g, "")
    .replaceAll(".", "")
    .replace(",", ".");

  const parsed = parseFloat(number);
  return Number.isNaN(parsed) ? Number.POSITIVE_INFINITY : parsed;
}

function readRoute() {
  const hash = location.hash || "#/";
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);

  return {
    section: parts[0] || "home",
    value: decodeURIComponent(parts.slice(1).join("/")),
  };
}

function setActiveMainNav() {
  const route = readRoute();

  document.querySelectorAll(".main-nav a").forEach((link) => {
    link.classList.toggle(
      "active",
      link.getAttribute("href") === location.hash,
    );
  });

  if (
    route.section === "products" ||
    route.section === "category" ||
    route.section === "product"
  ) {
    document
      .querySelector('.main-nav a[href="#/products"]')
      ?.classList.add("active");
  }

  if (route.section === "department") {
    document
      .querySelector(`.main-nav a[href="#/department/${route.value}"]`)
      ?.classList.add("active");
  }
}

function buildCategories() {
  const map = new Map();

  for (const product of state.products) {
    const name = getBestCategory(product);
    const slug = getCategorySlug(name);

    if (!map.has(slug)) {
      map.set(slug, {
        name,
        slug,
        count: 0,
      });
    }

    map.get(slug).count++;
  }

  state.categories = [...map.values()].sort((a, b) => {
    if (a.slug === MISC_CATEGORY_SLUG) return 1;
    if (b.slug === MISC_CATEGORY_SLUG) return -1;
    return a.name.localeCompare(b.name);
  });
}

function sortProducts(products) {
  const list = [...products];

  if (state.sort === "name-asc") {
    list.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }

  if (state.sort === "name-desc") {
    list.sort((a, b) => String(b.name).localeCompare(String(a.name)));
  }

  if (state.sort === "price-asc") {
    list.sort((a, b) => parsePrice(a.price) - parsePrice(b.price));
  }

  if (state.sort === "price-desc") {
    list.sort((a, b) => parsePrice(b.price) - parsePrice(a.price));
  }

  return list;
}

function filterProducts({
  categorySlug = "",
  department = "",
  includeMisc = false,
} = {}) {
  const query = state.query.toLowerCase().trim();

  return state.products.filter((product) => {
    const productCategorySlug = getCategorySlug(getBestCategory(product));

    if (
      HIDE_MISC_FROM_ALL &&
      !includeMisc &&
      !categorySlug &&
      productCategorySlug === MISC_CATEGORY_SLUG
    ) {
      return false;
    }

    if (categorySlug && productCategorySlug !== categorySlug) {
      return false;
    }

    if (department && getDepartment(product) !== department) {
      return false;
    }

    const searchText = [
      product.name,
      product.price,
      product.old_price,
      product.description,
      product.url,
      getBestCategory(product),
      product.on_sale ? "tilbud sale discount" : "",
    ]
      .join(" ")
      .toLowerCase();

    return !query || searchText.includes(query);
  });
}

function categorySidebar(activeSlug = "") {
  return `
    <aside class="category-drawer">
      <h2>Kategorier</h2>

      <select class="category-select" id="categorySelect">
        <option value="">Alle produkter</option>
        ${state.categories
          .map(
            (category) => `
          <option value="${escapeHtml(category.slug)}" ${category.slug === activeSlug ? "selected" : ""}>
            ${escapeHtml(category.name)} (${category.count})
          </option>
        `,
          )
          .join("")}
      </select>

      <div class="category-list">
        <a href="#/products" class="${!activeSlug ? "active" : ""}">
          <span>Alle produkter</span>
          <span>${filterProducts().length}</span>
        </a>

        ${state.categories
          .map(
            (category) => `
          <a href="#/category/${encodeURIComponent(category.slug)}" class="${category.slug === activeSlug ? "active" : ""}">
            <span>${escapeHtml(category.name)}</span>
            <span>${category.count}</span>
          </a>
        `,
          )
          .join("")}
      </div>
    </aside>
  `;
}

function bindCategorySelect() {
  const select = document.querySelector("#categorySelect");

  if (!select) {
    return;
  }

  select.addEventListener("change", () => {
    location.hash = select.value
      ? `#/category/${encodeURIComponent(select.value)}`
      : "#/products";
  });
}

function bindSortSelect() {
  const sort = document.querySelector("#sortSelect");

  if (!sort) {
    return;
  }

  sort.value = state.sort;

  sort.addEventListener("change", () => {
    state.sort = sort.value;
    render();
  });
}

function productCard(product) {
  const image = getImage(product);
  const variants = Array.isArray(product.variants)
    ? product.variants.length
    : 0;
  const onSale = isOnSale(product);

  return `
    <a class="product-card ${onSale ? "product-card--sale" : ""}" href="#/product/${encodeURIComponent(getProductId(product))}">
      <div class="product-image">
        ${
          image
            ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(product.name || "Produkt")}" loading="lazy">`
            : `<span class="no-image">Intet billede</span>`
        }
      </div>

      <div class="product-info">
        <h3>${escapeHtml(product.name || "Unnamed product")}</h3>

        <div class="price-row">
          ${priceHtml(product)}

          ${
            onSale
              ? ""
              : variants
                ? `<span class="variant-note">Flere varianter</span>`
                : ""
          }
        </div>

        <p class="description">${escapeHtml(product.description || "").slice(0, 130)}</p>
      </div>
    </a>
  `;
}

function productGrid(products) {
  if (!products.length) {
    return `<div class="empty-card">Ingen produkter fundet.</div>`;
  }

  return `<div class="product-grid">${products.map(productCard).join("")}</div>`;
}

function section(title, products, link = "#/products") {
  if (!products.length) {
    return "";
  }

  return `
    <section class="product-section">
      <div class="section-title">
        <h2>${escapeHtml(title)}</h2>
        <a href="${link}">Udforsk produkter</a>
      </div>

      ${productGrid(products.slice(0, 8))}
    </section>
  `;
}

function renderHome() {
  const all = sortProducts(filterProducts());
  const saleProducts = all.filter(isOnSale);
  const hiFi = sortProducts(filterProducts({ department: "hi-fi" }));
  const instruments = sortProducts(
    filterProducts({ department: "musikinstrumenter" }),
  );

  app.innerHTML = `
    <section class="hero">
      <div class="hero-copy">
        <p class="eyebrow">Sønderjyllands pladebutik, HiFi & musikbutik</p>
        <h1>MusicDude med dynamisk produktkatalog</h1>
        <p>
          Prototype bygget omkring en lokal JSON-fil. Produkter, kategorier,
          søgning og produktsider bliver genereret automatisk fra scraperens output.
        </p>

        <div class="hero-actions">
          <a class="primary-button" href="#/products">Se produktsortiment</a>
          <a class="secondary-button" href="#/workshop">Værksted</a>
        </div>
      </div>

      <div class="hero-panel" aria-hidden="true">
        <div class="record"></div>
        <div class="hero-badge">
          <span>Vinyl / LP</span>
          <span>HiFi</span>
          <span>Instrumenter</span>
        </div>
      </div>
    </section>

    ${section("Tilbud", saleProducts, "#/products")}
    ${section("Nyheder", all, "#/products")}
    ${section("Udvalgte Lyd produkter", hiFi, "#/department/hi-fi")}
    ${section("Udvalgte Produkter", instruments.length ? instruments : all.slice(8), "#/department/musikinstrumenter")}
  `;
}

function renderListing({
  title = "Alle produkter",
  categorySlug = "",
  department = "",
} = {}) {
  const products = sortProducts(
    filterProducts({
      categorySlug,
      department,
      includeMisc: categorySlug === MISC_CATEGORY_SLUG,
    }),
  );

  app.innerHTML = `
    <section class="layout">
      ${categorySidebar(categorySlug)}

      <section>
        <div class="content-head">
          <div>
            <h1>${escapeHtml(title)}</h1>
            <p>${products.length} produkter fundet</p>
          </div>

          <select class="sort-select" id="sortSelect">
            <option value="name-asc">Navn A-Z</option>
            <option value="name-desc">Navn Z-A</option>
            <option value="price-asc">Pris lav-høj</option>
            <option value="price-desc">Pris høj-lav</option>
          </select>
        </div>

        ${productGrid(products)}
      </section>
    </section>
  `;

  bindCategorySelect();
  bindSortSelect();
}

function renderProduct(productId) {
  const product = state.products.find(
    (item) => getProductId(item) === productId,
  );

  if (!product) {
    app.innerHTML = `<div class="empty-card">Produktet blev ikke fundet. <a href="#/products">Tilbage til produkter</a></div>`;
    return;
  }

  const image = getImage(product);
  const variants = Array.isArray(product.variants) ? product.variants : [];

  app.innerHTML = `
    <p><a class="secondary-button" href="#/products">← Tilbage til produkter</a></p>

    <article class="product-detail ${isOnSale(product) ? "product-detail--sale" : ""}">
      <div class="detail-image">
        ${
          image
            ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(product.name || "Produkt")}">`
            : `<span class="no-image">Intet billede</span>`
        }
      </div>

      <div class="detail-copy">
        <p class="eyebrow">${escapeHtml(getBestCategory(product))}</p>
        <h1>${escapeHtml(product.name || "Unnamed product")}</h1>
        ${priceHtml(product, { detail: true })}
        <p class="description">${escapeHtml(product.description || "Ingen beskrivelse registreret.")}</p>

        <div class="meta-grid">
          <div><strong>Kategori:</strong> ${escapeHtml(getBestCategory(product))}</div>
          <div><strong>Lagerstatus:</strong> ${product.in_stock === false ? "Ikke på lager" : "På lager / ukendt"}</div>
          <div><strong>Original URL:</strong> ${escapeHtml(product.url || "")}</div>
          <div><strong>Varianter:</strong> ${variants.length || "Ingen registreret"}</div>
        </div>

        ${
          variants.length
            ? `
              <h2>Varianter</h2>
              <div class="pill-row">
                ${variants.map((variant) => `<span class="pill">${escapeHtml(variant.variant_id || "variant")}</span>`).join("")}
              </div>
            `
            : ""
        }
      </div>
    </article>
  `;
}

function renderStaticPage(type) {
  const pages = {
    workshop: {
      title: "Værksted",
      body: "Her kan der senere tilføjes information om reparation, service, setup af instrumenter og HiFi-værksted.",
    },
    cart: {
      title: "Indkøbskurv",
      body: "Prototypekurven er tom. Her kan der senere kobles rigtig kurvlogik på.",
    },
    contact: {
      title: "Kontakt os",
      body: "Kontaktformular eller kontaktinformation kan tilføjes her.",
    },
    terms: {
      title: "Betingelser",
      body: "Handelsbetingelser kan tilføjes her.",
    },
    shipping: {
      title: "Fragt betingelser",
      body: "Fragtinformation kan tilføjes her.",
    },
    privacy: {
      title: "Fortrolighedspolitik",
      body: "Privatlivspolitik kan tilføjes her.",
    },
    cookies: {
      title: "Cookiepolitik",
      body: "Cookieinformation kan tilføjes her.",
    },
  };

  const page = pages[type] || {
    title: "Side",
    body: "Denne side er en placeholder i prototypen.",
  };

  app.innerHTML = `
    <section class="page-card">
      <h1 class="page-title">${escapeHtml(page.title)}</h1>
      <p>${escapeHtml(page.body)}</p>
    </section>
  `;
}

function render() {
  setActiveMainNav();

  const route = readRoute();

  if (route.section === "home") {
    renderHome();
    return;
  }

  if (route.section === "products") {
    renderListing({ title: "Alle produkter" });
    return;
  }

  if (route.section === "category") {
    const category = state.categories.find((item) => item.slug === route.value);

    renderListing({
      title: category ? category.name : "Kategori",
      categorySlug: route.value,
    });

    return;
  }

  if (route.section === "department") {
    renderListing({
      title: departmentTitle(route.value),
      department: route.value,
    });

    return;
  }

  if (route.section === "product") {
    renderProduct(route.value);
    return;
  }

  renderStaticPage(route.section);
}

async function loadCatalog() {
  try {
    const response = await fetch(DATA_URL);

    if (!response.ok) {
      throw new Error(`Kunne ikke indlæse ${DATA_URL}`);
    }

    const data = await response.json();

    state.products = Array.isArray(data)
      ? data
      : Array.isArray(data.products)
        ? data.products
        : [];

    buildCategories();
    render();
  } catch (error) {
    app.innerHTML = `
      <section class="empty-card">
        <h1>Kunne ikke indlæse products.json</h1>
        <p>
          Læg <code>products.json</code> i samme mappe som <code>index.html</code>,
          <code>style.css</code> og <code>app.js</code>.
        </p>
        <p>Kør derefter siden gennem en lokal server:</p>
        <p><code>python -m http.server 8000</code></p>
        <p>${escapeHtml(error.message)}</p>
      </section>
    `;
  }
}

searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  location.hash = "#/products";
});

searchInput.addEventListener("input", () => {
  state.query = searchInput.value;
  render();
});

menuButton.addEventListener("click", () => {
  const isOpen = mainMenu.classList.toggle("open");
  menuButton.setAttribute("aria-expanded", String(isOpen));
});

window.addEventListener("hashchange", () => {
  mainMenu.classList.remove("open");
  menuButton.setAttribute("aria-expanded", "false");
  render();
});

loadCatalog();
