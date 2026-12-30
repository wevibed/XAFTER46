// DEMO DATA ONLY. 10 categories x 30 products. Brands and product lines are real so search and photo
// matching can be tried on identifiable things; every price is an invented demonstration price in USD.
// Line format: brand|product name|subcategory|demo price USD|key details   (empty brand = unbranded)

export const CATEGORIES: Array<{ slug: string; name: string; lines: string }> = [
  {
    slug: 'electronics',
    name: 'Electronics',
    lines: `Samsung|Galaxy A15 128GB|Smartphones|165|6.5-inch display, 128GB storage, 50MP camera
Samsung|Galaxy A05 64GB|Smartphones|95|6.7-inch display, 64GB storage
Tecno|Spark 20 128GB|Smartphones|125|6.56-inch display, 128GB storage
Tecno|Camon 20 256GB|Smartphones|195|6.67-inch AMOLED display, 256GB storage
Infinix|Hot 40i 128GB|Smartphones|115|6.56-inch display, 128GB storage
Infinix|Smart 8 64GB|Smartphones|85|6.6-inch display, 64GB storage
Xiaomi|Redmi 13C 128GB|Smartphones|120|6.74-inch display, 128GB storage
Xiaomi|Redmi Note 13 256GB|Smartphones|215|6.67-inch AMOLED display, 256GB storage
Apple|iPhone 13 128GB|Smartphones|520|6.1-inch OLED display, 128GB storage
HP|15s Core i5 8GB 512GB Laptop|Laptops|520|15.6-inch, Intel Core i5, 8GB RAM, 512GB SSD
Lenovo|IdeaPad 3 Core i3 8GB 256GB Laptop|Laptops|410|15.6-inch, Intel Core i3, 8GB RAM, 256GB SSD
Dell|Inspiron 15 3520 Core i5 Laptop|Laptops|560|15.6-inch, Intel Core i5, 8GB RAM, 512GB SSD
Acer|Aspire 3 Ryzen 5 8GB 512GB Laptop|Laptops|480|15.6-inch, AMD Ryzen 5, 8GB RAM, 512GB SSD
JBL|Flip 6 Bluetooth Speaker|Audio|115|Portable, IP67 waterproof, 12 hours playtime
JBL|Tune 510BT Wireless Headphones|Audio|42|On-ear, Bluetooth, 40 hours battery
Sony|WH-CH520 Wireless Headphones|Audio|58|On-ear, Bluetooth, 50 hours battery
Oraimo|FreePods 4 Wireless Earbuds|Audio|35|True wireless, noise cancelling
Hisense|43A6K 43 inch Smart TV|Televisions|285|43-inch 4K UHD, smart TV
Samsung|32T5300 32 inch Smart TV|Televisions|235|32-inch Full HD, smart TV
LG|43UR7300 43 inch Smart TV|Televisions|330|43-inch 4K UHD, smart TV
Samsung|980 500GB NVMe SSD|Storage|52|500GB, M.2 NVMe
Kingston|NV2 500GB NVMe SSD|Storage|45|500GB, M.2 NVMe
SanDisk|Ultra 128GB USB Flash Drive|Storage|16|128GB, USB 3.0
Seagate|Expansion 1TB Portable Hard Drive|Storage|68|1TB, USB 3.0
TP-Link|Archer C6 Wi-Fi Router|Networking|38|AC1200 dual band, 4 antennas
Anker|PowerCore 20000mAh Power Bank|Power|48|20000mAh, fast charging
Oraimo|Traveler 10000mAh Power Bank|Power|19|10000mAh, dual USB output
Logitech|M171 Wireless Mouse|Computer accessories|14|Wireless, 2.4GHz USB receiver
Canon|PIXMA G3411 Ink Tank Printer|Printers|215|Wi-Fi, print, scan and copy
Epson|EcoTank L3250 Printer|Printers|235|Wi-Fi, print, scan and copy`,
  },
  {
    slug: 'clothing',
    name: 'Clothing',
    lines: `Nike|Dri-FIT Training T-Shirt Men|T-shirts|28|Moisture-wicking fabric, regular fit
Adidas|Essentials 3-Stripes T-Shirt|T-shirts|26|Cotton jersey, regular fit
Puma|Essentials Logo T-Shirt|T-shirts|22|Cotton, regular fit
Fruit of the Loom|Original Crew T-Shirt 3 Pack|T-shirts|20|100% cotton, pack of 3
Gildan|Heavy Cotton T-Shirt|T-shirts|9|Heavy cotton, unisex
Under Armour|Tech 2.0 Short Sleeve Shirt|T-shirts|27|Quick-dry fabric
Levi's|501 Original Jeans Men|Jeans|65|Straight fit, button fly
Levi's|511 Slim Jeans Men|Jeans|62|Slim fit, stretch denim
Wrangler|Regular Fit Jeans Men|Jeans|40|Regular fit denim
Lee|Regular Straight Jeans Men|Jeans|42|Regular straight fit denim
Nike|Club Fleece Pullover Hoodie|Hoodies|55|Fleece, kangaroo pocket
Adidas|Essentials Fleece Hoodie|Hoodies|52|Fleece, drawcord hood
Champion|Reverse Weave Hoodie|Hoodies|58|Heavy fleece, relaxed fit
Puma|Essentials Fleece Joggers|Trousers|40|Fleece, tapered fit
Nike|Sportswear Tech Fleece Joggers|Trousers|70|Lightweight fleece, tapered fit
Adidas|Tiro 23 Track Pants|Trousers|38|Slim fit, zip ankles
Polo Ralph Lauren|Classic Fit Polo Shirt|Polo shirts|75|Cotton mesh, embroidered logo
Lacoste|Classic Fit L.12.12 Polo Shirt|Polo shirts|85|Petit pique cotton
Tommy Hilfiger|Slim Fit Polo Shirt|Polo shirts|60|Cotton, slim fit
Jockey|Cotton Briefs 3 Pack Men|Underwear|14|Cotton, pack of 3
Hanes|Boxer Briefs 3 Pack Men|Underwear|16|Cotton blend, pack of 3
Nike|Dri-FIT Running Shorts|Shorts|30|Lightweight, built-in brief
Adidas|Entrada 22 Training Shorts|Shorts|24|Recycled polyester
Columbia|Switchback III Rain Jacket Men|Jackets|75|Waterproof, packable hood
The North Face|Resolute Rain Jacket|Jackets|85|Waterproof, breathable
Uniqlo|Ultra Light Down Jacket|Jackets|75|Lightweight down, packable
Cotton On|Women's Maxi Dress|Dresses|32|Soft jersey, floor length
H&M|Women's Wrap Dress|Dresses|38|Viscose, wrap front
Adidas|Women's 3-Stripes Leggings|Leggings|32|Stretch fabric, full length
Nike|One Women's High-Waisted Leggings|Leggings|42|Stretch fabric, high waist`,
  },
  {
    slug: 'shoes',
    name: 'Shoes',
    lines: `Nike|Air Force 1 '07 Sneakers|Sneakers|110|Leather upper, cushioned sole
Nike|Air Max 90 Sneakers|Sneakers|140|Visible Air unit, leather and mesh
Nike|Revolution 7 Running Shoes|Running shoes|65|Breathable mesh, foam midsole
Nike|Downshifter 13 Running Shoes|Running shoes|60|Mesh upper, lightweight
Nike|Court Vision Low Sneakers|Sneakers|75|Leather look upper, rubber sole
Adidas|Stan Smith Sneakers|Sneakers|90|Leather upper, classic court style
Adidas|Superstar Sneakers|Sneakers|95|Leather upper, shell toe
Adidas|Runfalcon 3.0 Running Shoes|Running shoes|55|Mesh upper, cushioned midsole
Adidas|Duramo SL Running Shoes|Running shoes|60|Lightweight mesh, EVA midsole
Adidas|Samba OG Sneakers|Sneakers|100|Leather upper, suede overlays
Puma|Softride Enzo Evo Running Shoes|Running shoes|50|Soft foam, mesh upper
Puma|Smash v2 Sneakers|Sneakers|45|Synthetic leather, court style
Puma|RS-X Sneakers|Sneakers|105|Chunky sole, mesh and leather
New Balance|574 Sneakers|Sneakers|85|Suede and mesh, ENCAP midsole
New Balance|530 Sneakers|Sneakers|100|Mesh upper, ABZORB cushioning
Converse|Chuck Taylor All Star High Top|Sneakers|65|Canvas upper, rubber toe cap
Converse|Chuck Taylor All Star Low Top|Sneakers|60|Canvas upper, rubber toe cap
Vans|Old Skool Sneakers|Sneakers|70|Suede and canvas, waffle sole
Vans|Authentic Sneakers|Sneakers|60|Canvas upper, vulcanised sole
Skechers|Go Walk 6 Walking Shoes|Walking shoes|70|Lightweight, flexible sole
Skechers|Summits Training Shoes|Walking shoes|60|Mesh upper, cushioned insole
Reebok|Classic Leather Sneakers|Sneakers|75|Leather upper, EVA midsole
Reebok|Nano X3 Training Shoes|Training shoes|80|Flexweave upper, stable heel
Crocs|Classic Clog|Sandals and slides|40|Lightweight, ventilated
Crocs|Classic Slide|Sandals and slides|28|Lightweight, one piece
Bata|Men's Leather School Shoes Black|School shoes|28|Leather, lace-up, black
Clarks|Desert Boot Suede|Boots|105|Suede upper, crepe sole
Timberland|6-Inch Premium Waterproof Boot|Boots|150|Waterproof leather
Caterpillar|Colorado Boot|Boots|95|Leather work boot
Havaianas|Slim Flip Flops|Sandals and slides|18|Rubber sole, slim strap`,
  },
  {
    slug: 'home-appliances',
    name: 'Home appliances',
    lines: `Hisense|230L Double Door Fridge Freezer|Fridges and freezers|340|230 litres, frost free
Defy|270L Fridge Freezer|Fridges and freezers|380|270 litres, energy efficient
LG|260L Top Freezer Fridge|Fridges and freezers|450|260 litres, inverter compressor
Samsung|300L Double Door Fridge|Fridges and freezers|520|300 litres, digital inverter
Defy|200L Chest Freezer|Fridges and freezers|280|200 litres, lockable lid
Hisense|142L Chest Freezer|Fridges and freezers|240|142 litres, lockable lid
LG|7kg Top Load Washing Machine|Washing machines|360|7kg capacity, top load
Hisense|7kg Top Load Washing Machine|Washing machines|300|7kg capacity, top load
Samsung|8kg Front Load Washing Machine|Washing machines|480|8kg capacity, front load
Defy|4 Plate Electric Stove with Oven|Cookers|330|4 plates, electric oven
Mellerware|2 Plate Hot Plate|Cookers|28|2 plates, electric
Russell Hobbs|Electric Kettle 1.7L|Small appliances|28|1.7 litres, 2200W
Kenwood|Stainless Steel Kettle 1.7L|Small appliances|30|1.7 litres, stainless steel
Philips|Daily Collection Air Fryer 4.1L|Small appliances|95|4.1 litres, 1500W
Ninja|Air Fryer 3.8L|Small appliances|110|3.8 litres, 1550W
Philips|350W Blender|Small appliances|40|350W, 1.5 litre jug
Kenwood|Blender 1.5L|Small appliances|55|1.5 litre jug, 500W
Binatone|20L Microwave Oven|Microwaves|85|20 litres, 700W
Samsung|23L Microwave Oven|Microwaves|100|23 litres, 800W
LG|20L Microwave Oven|Microwaves|95|20 litres, 700W
Mellerware|Rice Cooker 1.8L|Small appliances|35|1.8 litres, keep warm
Panasonic|Rice Cooker 1.8L|Small appliances|55|1.8 litres, non-stick pot
Philips|Steam Iron 2000W|Irons|35|2000W, steam burst
Russell Hobbs|Steam Iron 2400W|Irons|30|2400W, non-stick soleplate
Mellerware|Stand Fan 16 inch|Fans and heaters|35|16 inch, 3 speeds
Goldair|9 Fin Oil Heater|Fans and heaters|55|9 fins, thermostat
Hisense|Hot and Cold Water Dispenser|Small appliances|130|Hot and cold, floor standing
Midea|12000 BTU Split Air Conditioner|Air conditioners|380|12000 BTU, split unit
Philips|PowerPro 2000W Vacuum Cleaner|Vacuum cleaners|110|2000W, bagless
Black+Decker|Dustbuster Handheld Vacuum|Vacuum cleaners|65|Cordless, handheld`,
  },
  {
    slug: 'hardware',
    name: 'Hardware',
    lines: `Bosch|GSB 550 Impact Drill|Power tools|55|550W, impact function
Bosch|GWS 7-115 Angle Grinder|Power tools|70|720W, 115mm disc
Makita|HP1630 Hammer Drill|Power tools|85|710W, 16mm chuck
Makita|9557HN Angle Grinder|Power tools|60|840W, 115mm disc
DeWalt|DCD771 18V Cordless Drill|Power tools|140|18V, 2 speed
Black+Decker|500W Hammer Drill|Power tools|45|500W, variable speed
Ryobi|18V ONE+ Cordless Drill|Power tools|95|18V, 24 position clutch
Makita|DHP482 18V Cordless Combi Drill|Power tools|145|18V LXT, brushless
Bosch|GST 650 Professional Jigsaw|Power tools|75|650W, pendulum action
Stanley|5m Tape Measure|Hand tools|6|5 metre, metric and imperial
Stanley|FatMax 16oz Claw Hammer|Hand tools|18|16 oz, anti-vibe handle
Stanley|6 Piece Screwdriver Set|Hand tools|14|Flat and Phillips heads
Tork Craft|24 Piece Socket Set|Hand tools|30|1/2 inch drive
Bosch|100 Piece Drill Bit Set|Hand tools|25|Metal, wood and masonry bits
Irwin|10 inch Combination Pliers|Hand tools|12|10 inch, insulated grips
Stanley|10 inch Adjustable Wrench|Hand tools|12|10 inch, chrome finish
Bosch|GLM 30 Laser Distance Measure|Hand tools|85|Up to 30 metres
Stanley|FatMax Utility Knife|Hand tools|9|Retractable blade
Dulux|Weatherguard Exterior Paint White 5L|Paint|38|5 litres, exterior, white
Dulux|Interior Wall Paint White 20L|Paint|85|20 litres, interior, white
Plascon|Double Velvet Interior Paint 5L|Paint|45|5 litres, interior, velvet finish
UHU|All Purpose Glue 35ml|Adhesives|3|35ml, multi-purpose
3M|Silver Duct Tape 48mm x 50m|Adhesives|7|48mm x 50m, waterproof
Philips|LED Bulb 9W E27 2 Pack|Electrical|5|9W, E27 screw, pack of 2
Osram|LED Bulb 12W B22|Electrical|3|12W, B22 bayonet
Crabtree|13A Double Switched Socket|Electrical|6|13 amp, double
Yale|50mm Brass Padlock|Security|12|50mm, brass body
Master Lock|40mm Padlock|Security|10|40mm, laminated steel
Energizer|LED Torch 2 AA|Electrical|9|LED, 2 AA batteries
UNI-T|UT33A Digital Multimeter|Electrical|15|Digital, pocket size`,
  },
  {
    slug: 'furniture',
    name: 'Furniture',
    lines: `Restonic|Single Foam Mattress 91x188cm|Mattresses|110|Single, foam
Restonic|Double Foam Mattress 137x188cm|Mattresses|170|Double, foam
Sealy|Posturepedic Queen Mattress|Mattresses|390|Queen, pocket spring
Serta|Perfect Sleeper Queen Mattress|Mattresses|360|Queen, pocket spring
|Double Wooden Bed Frame|Beds|150|Double, solid wood
|Single Steel Bed Frame|Beds|75|Single, powder coated steel
|Bunk Bed Wooden Frame|Beds|220|Two single beds, wooden ladder
|3 Seater Fabric Sofa|Sofas|320|3 seats, fabric upholstery
|5 Seater Fabric Lounge Suite|Sofas|620|3+1+1, fabric upholstery
|L-Shaped Corner Sofa|Sofas|700|5 seats, fabric upholstery
|Leather Look Recliner Armchair|Chairs|240|Recliner, leather look
IKEA|POÄNG Armchair|Chairs|120|Bentwood frame, cushion
|Plastic Garden Chair|Chairs|9|Moulded plastic, outdoor
|Stackable Plastic Chair|Chairs|7|Moulded plastic, stackable
|6 Seater Dining Table Set|Dining|380|Table and 6 chairs, wood
|4 Seater Glass Top Dining Set|Dining|250|Glass top table and 4 chairs
|Wooden Coffee Table|Tables|70|Wood, rectangular
IKEA|LACK Coffee Table|Tables|30|Black-brown, 90x55cm
|TV Stand for 55 inch TV|TV units|110|Wood, 2 shelves
IKEA|BILLY Bookcase White|Storage|65|80x28x202cm, adjustable shelves
IKEA|KALLAX Shelf Unit 4x2|Storage|110|147x77cm, 8 compartments
|3 Door Wooden Wardrobe|Wardrobes|290|3 doors, hanging rail
|2 Door Steel Wardrobe|Wardrobes|120|2 doors, steel
|Bedside Cabinet 2 Drawer|Bedroom|45|2 drawers, wood
|5 Drawer Chest|Bedroom|130|5 drawers, wood
|Office Desk 120cm|Office|85|120cm, wood
|Ergonomic Mesh Office Chair|Office|75|Mesh back, adjustable height
|Computer Desk with Shelves|Office|95|Desk with shelves
|4 Tier Shoe Rack|Storage|18|4 tiers, holds 12 pairs
|2 Door Kitchen Cupboard Unit|Kitchen|150|2 doors, shelves`,
  },
  {
    slug: 'beauty-and-cosmetics',
    name: 'Beauty and cosmetics',
    lines: `Nivea|Soft Moisturising Cream 200ml|Skin care|5|200ml, face and body
Nivea|Men Deep Black Carbon Deodorant 150ml|Deodorants|4|150ml, spray
Vaseline|Original Petroleum Jelly 250ml|Skin care|3.5|250ml
Vaseline|Cocoa Radiant Body Lotion 400ml|Body lotion|6|400ml, cocoa butter
Dove|Beauty Bar 100g|Soap|1.5|100g, moisturising
Dove|Original Roll-On Deodorant 50ml|Deodorants|3|50ml, roll-on
Garnier|Micellar Cleansing Water 400ml|Skin care|9|400ml, all skin types
L'Oreal Paris|Revitalift Day Cream 50ml|Skin care|18|50ml, anti-wrinkle
Maybelline|Fit Me Matte Foundation 30ml|Makeup|9|30ml, matte finish
Maybelline|Lash Sensational Mascara|Makeup|10|Volumising, black
Revlon|Super Lustrous Lipstick|Makeup|8|Creamy finish
Revlon|ColorStay Foundation 30ml|Makeup|14|30ml, long wear
Cantu|Shea Butter Leave-In Conditioning Cream 453g|Hair care|9|453g, leave-in
Dark and Lovely|Relaxer Kit Regular|Hair care|7|Regular strength kit
Shea Moisture|Jamaican Black Castor Oil Shampoo 384ml|Hair care|12|384ml, strengthen and restore
Pantene|Pro-V Shampoo 400ml|Hair care|5|400ml
Head & Shoulders|Classic Clean Shampoo 400ml|Hair care|5|400ml, anti-dandruff
TRESemmé|Keratin Smooth Shampoo 400ml|Hair care|6|400ml, smoothing
Olay|Regenerist Micro-Sculpting Cream 50g|Skin care|22|50g, anti-ageing
Neutrogena|Hydro Boost Water Gel 50ml|Skin care|16|50ml, hyaluronic acid
CeraVe|Moisturising Lotion 236ml|Skin care|14|236ml, ceramides
Gillette|Blue3 Disposable Razors 3 Pack|Shaving|4|3 razors
Old Spice|Whitewater Deodorant Spray 150ml|Deodorants|4|150ml, spray
Axe|Black Deodorant Body Spray 150ml|Deodorants|3.5|150ml, spray
Rexona|Women Roll-On Deodorant 50ml|Deodorants|2.5|50ml, roll-on
Carotone|Brightening Body Lotion 300ml|Body lotion|6|300ml
Sunsilk|Black Shine Shampoo 350ml|Hair care|3.5|350ml
Adidas|Get Ready Eau de Toilette 100ml|Perfume|12|100ml, for men
Davidoff|Cool Water Eau de Toilette 125ml|Perfume|45|125ml, for men
Nivea|Sun Protect SPF 30 Lotion 200ml|Skin care|11|200ml, SPF 30`,
  },
  {
    slug: 'watches-and-jewellery',
    name: 'Watches and jewellery',
    lines: `Casio|F-91W Digital Watch|Watches|18|Digital, resin strap, alarm
Casio|A168WA-1 Vintage Digital Watch|Watches|28|Digital, stainless steel
Casio|MQ-24-7B Analog Watch|Watches|22|Analog, resin strap
Casio|MTP-1183A-7A Men's Analog Watch|Watches|40|Analog, stainless steel
Casio|G-Shock GA-2100-1A1 Watch|Watches|120|Shock resistant, 200m water resistant
Casio|G-Shock DW-5600E-1V Watch|Watches|85|Digital, shock resistant
Casio|Edifice EFR-526D-1A Chronograph|Watches|130|Chronograph, stainless steel
Citizen|Eco-Drive Men's Watch|Watches|160|Solar powered, stainless steel
Seiko|5 Automatic SNK809K1 Watch|Watches|140|Automatic movement, 30m water resistant
Timex|Weekender 40mm Watch|Watches|55|40mm, fabric strap
Fossil|Grant Chronograph Leather Watch|Watches|120|Chronograph, leather strap
Swatch|Skin Irony Watch|Watches|100|Slim, stainless steel
Lorus|Men's Analog Dress Watch|Watches|35|Analog, dress style
Apple|Watch SE 44mm|Smartwatches|230|44mm, heart rate, GPS
Samsung|Galaxy Watch6 40mm|Smartwatches|240|40mm, heart rate, GPS
Xiaomi|Smart Band 8|Smartwatches|35|AMOLED display, 16 day battery
Huawei|Band 8|Smartwatches|40|AMOLED display, 14 day battery
Oraimo|Watch 2 Pro Smartwatch|Smartwatches|30|Bluetooth calling, heart rate
Garmin|Forerunner 55 GPS Watch|Smartwatches|180|GPS, running features
Pandora|Moments Snake Chain Bracelet|Jewellery|75|Sterling silver
Pandora|Heart Charm|Jewellery|35|Sterling silver
Swarovski|Crystal Stud Earrings|Jewellery|70|Crystal, rhodium plated
|925 Sterling Silver Chain 18 inch|Jewellery|45|Sterling silver, 18 inch
|Gold Plated Hoop Earrings|Jewellery|12|Gold plated
|Stainless Steel Men's Cuban Link Chain|Jewellery|22|Stainless steel
|Silver Stud Earrings Pair|Jewellery|10|Silver plated
|9ct Gold Wedding Band|Jewellery|180|9ct gold
|Men's Leather Bracelet|Jewellery|8|Leather, adjustable
|Silver Couple Ring Set|Jewellery|35|Silver plated, set of 2
|Freshwater Pearl Necklace|Jewellery|40|Freshwater pearls`,
  },
  {
    slug: 'household-products',
    name: 'Household products',
    lines: `Omo|Auto Washing Powder 2kg|Laundry|7|2kg, for machines
Surf|Hand Washing Powder 2kg|Laundry|6|2kg, for hand washing
Ariel|Washing Powder 2kg|Laundry|8|2kg
Comfort|Pure Fabric Softener 2L|Laundry|5|2 litres
Sunlight|Dishwashing Liquid 750ml|Cleaning|2.5|750ml
Handy Andy|Cream Cleaner 750ml|Cleaning|3|750ml
Domestos|Thick Bleach 750ml|Cleaning|3|750ml
Harpic|Power Plus Toilet Cleaner 500ml|Cleaning|3.5|500ml
Jik|Bleach 750ml|Cleaning|2.5|750ml
Vim|Scouring Powder 500g|Cleaning|1.5|500g
Mr Muscle|Multi-Surface Cleaner 500ml|Cleaning|3.5|500ml
Dettol|Antiseptic Liquid 500ml|Hygiene|6|500ml
Dettol|Liquid Handwash 250ml|Hygiene|3|250ml
Lifebuoy|Soap Bar 175g|Hygiene|1|175g
Colgate|Total Toothpaste 100ml|Hygiene|3|100ml
Sensodyne|Original Toothpaste 100ml|Hygiene|5|100ml
Oral-B|Indicator Toothbrush 3 Pack|Hygiene|4|Pack of 3
Doom|Super Fast Insect Killer 300ml|Pest control|4|300ml
Baygon|Insect Spray 300ml|Pest control|4|300ml
Glade|Air Freshener Spray 300ml|Air care|3|300ml
Baby Soft|Toilet Paper 9 Pack|Paper products|5|9 rolls, 2 ply
Pampers|Baby Dry Size 4 Nappies 44 Pack|Baby|20|Size 4, 44 nappies
Always|Ultra Sanitary Pads 8 Pack|Hygiene|2|Pack of 8
Addis|Dustpan and Brush Set|Cleaning tools|4|Plastic, set of 2
Addis|Mop Bucket with Wringer 12L|Cleaning tools|10|12 litres
Vileda|Supermocio Mop|Cleaning tools|12|Microfibre head
Duracell|AA Alkaline Batteries 4 Pack|Batteries|4|Pack of 4
Eveready|Gold AAA Batteries 4 Pack|Batteries|2.5|Pack of 4
Tupperware|Lunch Box 1L|Kitchenware|6|1 litre, airtight
Pyrex|Glass Baking Dish 3L|Kitchenware|18|3 litres, glass`,
  },
  {
    slug: 'accessories',
    name: 'Accessories',
    lines: `Samsung|25W USB-C Super Fast Charger|Phone accessories|18|25W, USB-C
Apple|20W USB-C Power Adapter|Phone accessories|22|20W, USB-C
Anker|USB-C to USB-C Cable 1m|Phone accessories|10|1 metre, USB-C
Oraimo|Micro USB Charging Cable|Phone accessories|2|1 metre, micro USB
Spigen|Rugged Armor Case iPhone 13|Phone accessories|15|Shock absorbing, black
Baseus|Tempered Glass Screen Protector iPhone 13|Phone accessories|6|9H hardness
Baseus|65W GaN Fast Charger|Phone accessories|30|65W, 3 ports
Samsung|AKG Type-C Earphones|Phone accessories|14|Wired, USB-C
Baseus|Magnetic Car Phone Holder|Phone accessories|9|Magnetic, air vent mount
Nike|Brasilia Backpack|Bags|38|Padded straps, 24 litres
Adidas|Classic Backpack|Bags|35|Padded straps, 3 stripes
JanSport|SuperBreak Backpack|Bags|45|Lightweight, 25 litres
American Tourister|Rolling Suitcase 55cm|Bags|85|55cm, 4 wheels
Targus|Classic Laptop Backpack 15.6 inch|Bags|28|Fits 15.6 inch laptops
Targus|Laptop Sleeve 15.6 inch|Bags|12|Fits 15.6 inch laptops
Kipling|Basic Shoulder Bag|Bags|55|Lightweight nylon
Michael Kors|Jet Set Tote Bag|Bags|150|Saffiano leather
Tommy Hilfiger|Men's Leather Wallet|Wallets and belts|45|Leather, bifold
Levi's|Men's Leather Belt|Wallets and belts|25|Leather, metal buckle
Ray-Ban|Wayfarer RB2140 Sunglasses|Eyewear|140|Classic wayfarer frame
Ray-Ban|Aviator Classic RB3025 Sunglasses|Eyewear|150|Metal aviator frame
Nike|Dri-FIT Cap|Caps|18|Adjustable, moisture wicking
New Era|9FORTY Cap|Caps|25|Adjustable, curved peak
Adidas|Baseball Cap|Caps|20|Adjustable, cotton
Totes|Compact Umbrella|Umbrellas|12|Auto open, compact
Victorinox|Swiss Army Knife Classic SD|Gadgets|20|7 functions
Thermos|Stainless Steel Flask 500ml|Gadgets|20|500ml, vacuum insulated
Ellies|4 Way Surge Protected Multiplug|Electrical accessories|12|4 sockets, surge protection
Casio|FX-82ZA Plus Scientific Calculator|Stationery|18|Scientific, 252 functions
Parker|Jotter Ballpoint Pen|Stationery|12|Stainless steel, blue ink`,
  },
];
