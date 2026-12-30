# How products get into Harare Discovery

There are two kinds of records, and keeping them apart is what keeps the work small:

- **A product** lives once in the shared **catalogue**: name, brand, category, other names people use, one photo.
- **A listing** is one shop selling one product: that shop's price and whether it is in stock.

So 40 shops selling the same phone means 1 product and 40 listings. The photo is shared; each shop keeps its own price.

## The ways in

| Way | Who | What it creates |
|---|---|---|
| **Catalogue import** (admin app, Import, Catalogue tab) | You | Products only, no shop. This is how the catalogue is preloaded. Safe to run again. |
| **Pick from the catalogue** (shop link) | The shop | Listings. Tick products, type a price. Live at once, no approval. |
| **Shelf photo** (shop link) | The shop, or you at the shop | Listings, after the shop checks the proposed rows. Products not in the catalogue become requests. |
| **Request a product** (shop link) | The shop | A hidden product plus the shop's price, waiting for you. |
| **Requests page** (admin app) | You | Turns requests into catalogue products (Approve), or points them at an existing product (Same product), or Reject. |
| **One shop's price list** (admin app, Import, shop tab) | You | Listings for one shop from a spreadsheet; they wait for your review. |
| **Add a product** (admin app, Products) | You | One product at a time. |

## What you approve, and what you do not

- You approve **shops** (verify, then publish).
- You approve **new products** a shop asked for. Nothing else.
- Picking an existing catalogue product needs **no approval**: it is already checked.

## Preloading the catalogue

1. In the admin app open **Import**, **Catalogue (no shop)**.
2. Choose `seed/starter-catalogue-1.csv`, press **Check file**, read the result, then **Import**. Repeat with `starter-catalogue-2.csv`. (300 products, 10 categories.)
3. Photos: run `node scripts/resolveImages.ts` on a computer with internet (see NOTES). Photos it cannot find safely are listed in the **Needs a photo** tab of the Requests page, where you can add them with the phone camera.
4. Grow it: add rows to a copy of the template (Product, Brand, Category, Description, Other names, Photo link, Photo source page) and import it. Rows already there are skipped. Also watch the Requests page and the "searched but not found" list: they show what shops and customers want that the catalogue lacks.

## When a shop starts

1. Create the shop, verify it, publish it, and make its **shop link**; send the link on WhatsApp.
2. The shop opens it and taps **Pick from the catalogue**: choose a category, tick what it sells, type prices, **Add**.
3. For things the catalogue lacks: **Add from a shelf photo**, or **Not in the catalogue? Search or request it**.
4. Later the shop only taps **Everything is still correct today** or changes a price or stock.
