MusicDude dynamic prototype

Files:
- index.html
- style.css
- app.js

Usage:
1. Put your scraped products.json in this same folder.
2. Open a terminal in the folder.
3. Run:
   python -m http.server 8000
4. Visit:
   http://localhost:8000

Routes:
- #/                         homepage
- #/products                  all products
- #/category/<category-slug>  category page
- #/department/hi-fi          department page
- #/product/<product-id>      product detail
