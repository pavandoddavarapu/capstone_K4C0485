const Database = require("better-sqlite3");
const path = require("path");

const dbPath = path.join(__dirname, "smart_agri.db");
const db = new Database(dbPath);

// Enable foreign keys
db.pragma("foreign_keys = ON");

function initDatabase() {
  console.log("🌱 Initializing AgriConnect Database Schema...");

  // 1. Existing sensor_data table (Preserved 100%)
  db.prepare(`
    CREATE TABLE IF NOT EXISTS sensor_data (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      temperature REAL,
      humidity REAL,
      soil INTEGER,
      rain TEXT,
      recommendation TEXT,
      crop TEXT,
      disease TEXT,
      ts DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `).run();

  // 2. Users table (Preserved and safely migrated)
  db.prepare(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE,
      password TEXT
    )
  `).run();

  // Safely add new columns if they do not exist
  const existingCols = db.prepare("PRAGMA table_info(users)").all().map(c => c.name);

  if (!existingCols.includes("role")) {
    db.prepare("ALTER TABLE users ADD COLUMN role TEXT DEFAULT 'farmer'").run();
  }
  if (!existingCols.includes("full_name")) {
    db.prepare("ALTER TABLE users ADD COLUMN full_name TEXT").run();
  }
  if (!existingCols.includes("phone")) {
    db.prepare("ALTER TABLE users ADD COLUMN phone TEXT").run();
  }
  if (!existingCols.includes("email")) {
    db.prepare("ALTER TABLE users ADD COLUMN email TEXT").run();
  }
  if (!existingCols.includes("location")) {
    db.prepare("ALTER TABLE users ADD COLUMN location TEXT").run();
  }
  if (!existingCols.includes("is_verified")) {
    db.prepare("ALTER TABLE users ADD COLUMN is_verified INTEGER DEFAULT 0").run();
  }
  if (!existingCols.includes("avatar_url")) {
    db.prepare("ALTER TABLE users ADD COLUMN avatar_url TEXT").run();
  }
  if (!existingCols.includes("created_at")) {
    db.prepare("ALTER TABLE users ADD COLUMN created_at DATETIME").run();
  }

  // 3. Farmer Profiles
  db.prepare(`
    CREATE TABLE IF NOT EXISTS farmer_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE,
      farm_name TEXT,
      farm_size_acres REAL,
      primary_crops TEXT,
      soil_type TEXT,
      fpo_id INTEGER,
      certification TEXT,
      address TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `).run();

  // 4. Buyer Profiles
  db.prepare(`
    CREATE TABLE IF NOT EXISTS buyer_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE,
      company_name TEXT,
      buyer_type TEXT, -- Wholesale, Retailer, Processing, Exporter
      gst_number TEXT,
      delivery_address TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `).run();

  // 5. FPO (Farmer Producer Organizations)
  db.prepare(`
    CREATE TABLE IF NOT EXISTS fpos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE,
      name TEXT,
      registration_no TEXT,
      district TEXT,
      state TEXT,
      total_members INTEGER DEFAULT 0,
      contact_person TEXT,
      contact_phone TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `).run();

  // 6. FPO Member Farmers
  db.prepare(`
    CREATE TABLE IF NOT EXISTS fpo_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fpo_id INTEGER,
      farmer_name TEXT,
      contact TEXT,
      village TEXT,
      land_size_acres REAL,
      crops TEXT,
      joined_date TEXT,
      FOREIGN KEY (fpo_id) REFERENCES fpos(id) ON DELETE CASCADE
    )
  `).run();

  // 7. Products Listings (Marketplace)
  db.prepare(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      seller_id INTEGER,
      seller_role TEXT DEFAULT 'farmer', -- 'farmer' or 'fpo'
      crop_name TEXT NOT NULL,
      category TEXT NOT NULL, -- Cereals & Grains, Pulses, Fruits & Vegetables, Cash Crops, Oilseeds
      variety TEXT,
      description TEXT,
      quantity REAL NOT NULL,
      unit TEXT NOT NULL DEFAULT 'quintal', -- 'kg', 'quintal', 'tonnes'
      price_per_unit REAL NOT NULL,
      harvest_date TEXT,
      expected_delivery_date TEXT,
      quality_grade TEXT DEFAULT 'Grade A', -- Grade A, Grade B, Premium Export
      farming_method TEXT DEFAULT 'Conventional', -- Organic, Conventional, Natural Farming
      pickup_location TEXT NOT NULL,
      images TEXT, -- JSON array of image URLs
      status TEXT DEFAULT 'active', -- active, sold_out, paused
      is_fpo_aggregated INTEGER DEFAULT 0,
      source_farm_count INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (seller_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `).run();

  // 8. Orders
  db.prepare(`
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT UNIQUE,
      buyer_id INTEGER,
      seller_id INTEGER,
      product_id INTEGER,
      crop_name TEXT,
      quantity REAL,
      unit TEXT,
      unit_price REAL,
      subtotal REAL,
      logistics_fee REAL DEFAULT 0,
      total_amount REAL,
      payment_method TEXT DEFAULT 'Cash on Delivery / Offline',
      payment_status TEXT DEFAULT 'Pending', -- Pending, Paid, Escrow Hold
      order_status TEXT DEFAULT 'Order Placed',
      delivery_address TEXT,
      buyer_notes TEXT,
      logistics_partner_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (buyer_id) REFERENCES users(id),
      FOREIGN KEY (seller_id) REFERENCES users(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    )
  `).run();

  // 9. Bulk Purchase Requests
  db.prepare(`
    CREATE TABLE IF NOT EXISTS bulk_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      buyer_id INTEGER,
      crop_name TEXT,
      required_quantity REAL,
      unit TEXT DEFAULT 'quintal',
      target_price_per_unit REAL,
      delivery_location TEXT,
      needed_by_date TEXT,
      status TEXT DEFAULT 'open', -- open, quoted, fulfilled, closed
      additional_notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (buyer_id) REFERENCES users(id)
    )
  `).run();

  // 10. Bulk Quotes from Farmers / FPOs
  db.prepare(`
    CREATE TABLE IF NOT EXISTS bulk_quotes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER,
      seller_id INTEGER,
      offered_price REAL,
      offered_quantity REAL,
      message TEXT,
      status TEXT DEFAULT 'pending', -- pending, accepted, rejected
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (request_id) REFERENCES bulk_requests(id) ON DELETE CASCADE,
      FOREIGN KEY (seller_id) REFERENCES users(id)
    )
  `).run();

  // 11. Logistics Partners
  db.prepare(`
    CREATE TABLE IF NOT EXISTS logistics_partners (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE,
      company_name TEXT,
      fleet_size INTEGER DEFAULT 1,
      service_areas TEXT,
      base_rate_per_km REAL DEFAULT 35,
      is_verified INTEGER DEFAULT 1,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `).run();

  // 12. Logistics Vehicles
  db.prepare(`
    CREATE TABLE IF NOT EXISTS logistics_vehicles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      partner_id INTEGER,
      vehicle_type TEXT, -- Mini Truck (Tata Ace), Standard Truck (10 Ton), Heavy Truck (25 Ton), Reefer Van
      vehicle_number TEXT,
      capacity_tonnes REAL,
      driver_name TEXT,
      driver_phone TEXT,
      rate_per_km REAL,
      status TEXT DEFAULT 'available', -- available, on_trip, maintenance
      FOREIGN KEY (partner_id) REFERENCES logistics_partners(id) ON DELETE CASCADE
    )
  `).run();

  // 13. Deliveries (Tracks the 8-stage supply chain)
  db.prepare(`
    CREATE TABLE IF NOT EXISTS deliveries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER UNIQUE,
      partner_id INTEGER,
      vehicle_id INTEGER,
      pickup_address TEXT,
      drop_address TEXT,
      distance_km REAL,
      est_cost REAL,
      status TEXT DEFAULT 'Order Placed',
      estimated_delivery_time TEXT,
      tracking_notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (partner_id) REFERENCES logistics_partners(id),
      FOREIGN KEY (vehicle_id) REFERENCES logistics_vehicles(id)
    )
  `).run();

  // 14. Market Prices (AGMARKNET & eNAM benchmarks)
  db.prepare(`
    CREATE TABLE IF NOT EXISTS market_prices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      crop_name TEXT NOT NULL,
      category TEXT NOT NULL,
      mandi_name TEXT NOT NULL,
      state TEXT NOT NULL,
      min_price REAL,
      max_price REAL,
      modal_price REAL,
      price_unit TEXT DEFAULT '₹ / Quintal',
      trend TEXT DEFAULT 'stable', -- up, down, stable
      trend_percentage REAL DEFAULT 0,
      date TEXT,
      source TEXT DEFAULT 'AGMARKNET / eNAM Official Data'
    )
  `).run();

  // 15. Reviews & Ratings
  db.prepare(`
    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reviewer_id INTEGER,
      target_user_id INTEGER,
      product_id INTEGER,
      rating INTEGER CHECK(rating >= 1 AND rating <= 5),
      comment TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (reviewer_id) REFERENCES users(id),
      FOREIGN KEY (target_user_id) REFERENCES users(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    )
  `).run();

  // 16. AI Crop Advisories History
  db.prepare(`
    CREATE TABLE IF NOT EXISTS ai_crop_advisories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      crop_name TEXT,
      soil_moisture REAL,
      temperature REAL,
      humidity REAL,
      rain_status TEXT,
      disease_detected TEXT,
      health_score INTEGER,
      advisory_message TEXT,
      recommended_fertilizer TEXT,
      market_opportunity TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    )
  `).run();

  // Seed default admin and demo personas
  seedDemoData();
}

function seedDemoData() {
  // Update or insert admin
  const admin = db.prepare("SELECT * FROM users WHERE username = 'admin'").get();
  if (admin) {
    db.prepare(`
      UPDATE users 
      SET role = 'admin', full_name = 'System Administrator', phone = '+91 98765 00001', 
          email = 'admin@agriconnect.org', location = 'New Delhi', is_verified = 1
      WHERE id = ?
    `).run(admin.id);
  } else {
    db.prepare(`
      INSERT INTO users (username, password, role, full_name, phone, email, location, is_verified)
      VALUES ('admin', 'admin123', 'admin', 'System Administrator', '+91 98765 00001', 'admin@agriconnect.org', 'New Delhi', 1)
    `).run();
  }

  // Preserve Eliyas account if present, give farmer role
  const eliyas = db.prepare("SELECT * FROM users WHERE username = 'Eliyas'").get();
  if (eliyas && (!eliyas.role || eliyas.role === 'farmer')) {
    db.prepare(`
      UPDATE users 
      SET role = 'farmer', full_name = 'Eliyas Khan', phone = '+91 98765 43210', 
          email = 'eliyas@smartagri.org', location = 'Phagwara, Punjab', is_verified = 1
      WHERE id = ?
    `).run(eliyas.id);
  }

  // Seed Demo Accounts:
  // 1. Farmer: User XYZ
  let farmerUser = db.prepare("SELECT * FROM users WHERE username = 'farmer'").get();
  if (!farmerUser) {
    const res = db.prepare(`
      INSERT INTO users (username, password, role, full_name, phone, email, location, is_verified, avatar_url)
      VALUES ('farmer', 'farm123', 'farmer', 'User XYZ', '+91 98250 12345', 'userxyz@cropmind.local', 'Anand, Gujarat', 1, '')
    `).run();
    farmerUser = { id: res.lastInsertRowid };

    db.prepare(`
      INSERT INTO farmer_profiles (user_id, farm_name, farm_size_acres, primary_crops, soil_type, address)
      VALUES (?, 'Krishi Ratna Organic Farm', 14.5, 'Wheat, Mustard, Cotton', 'Alluvial Loam', 'Plot 42, Borsad Road, Anand, Gujarat')
    `).run(farmerUser.id);
  } else if (farmerUser.full_name === 'Patel' || farmerUser.full_name === 'Ramesh Patel') {
    db.prepare("UPDATE users SET full_name = 'User XYZ' WHERE id = ?").run(farmerUser.id);
  }
  // Remove external profile photos so UI uses the clean blank person icon
  db.prepare("UPDATE users SET avatar_url = '' WHERE avatar_url LIKE '%unsplash%'").run();

  // 2. Buyer: Apex Agro Foods
  let buyerUser = db.prepare("SELECT * FROM users WHERE username = 'apex_foods'").get();
  if (!buyerUser) {
    const res = db.prepare(`
      INSERT INTO users (username, password, role, full_name, phone, email, location, is_verified, avatar_url)
      VALUES ('apex_foods', 'buyer123', 'buyer', 'Sunil Verma (Apex Foods)', '+91 99110 54321', 'procurement@apexfoods.in', 'Azadpur, New Delhi', 1, 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150')
    `).run();
    buyerUser = { id: res.lastInsertRowid };

    db.prepare(`
      INSERT INTO buyer_profiles (user_id, company_name, buyer_type, gst_number, delivery_address)
      VALUES (?, 'Apex Agro Foods Ltd.', 'Wholesale Buyer & Food Processor', '07AAACA1234F1Z5', 'Warehouse B-4, Azadpur Mandi Complex, New Delhi 110033')
    `).run(buyerUser.id);
  }

  // 3. FPO: Sahyadri Kisan Producer Co.
  let fpoUser = db.prepare("SELECT * FROM users WHERE username = 'sahyadri_fpo'").get();
  let fpoRecord;
  if (!fpoUser) {
    const res = db.prepare(`
      INSERT INTO users (username, password, role, full_name, phone, email, location, is_verified, avatar_url)
      VALUES ('sahyadri_fpo', 'fpo123', 'fpo', 'Sahyadri Kisan Producer Org', '+91 94220 98765', 'contact@sahyadrifpo.org', 'Nashik, Maharashtra', 1, 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150')
    `).run();
    fpoUser = { id: res.lastInsertRowid };

    const fpoRes = db.prepare(`
      INSERT INTO fpos (user_id, name, registration_no, district, state, total_members, contact_person, contact_phone)
      VALUES (?, 'Sahyadri Kisan Farmers Producer Company', 'FPO-MH-2023-8874', 'Nashik', 'Maharashtra', 240, 'Vilas Shinde (Director)', '+91 94220 98765')
    `).run(fpoUser.id);
    fpoRecord = { id: fpoRes.lastInsertRowid };

    // Add FPO members
    const members = [
      ['Kisanrao Jadhav', '+91 98221 11001', 'Dindori', 6.5, 'Tomatoes, Grapes', '2023-04-12'],
      ['Baburao Gaikwad', '+91 98221 22002', 'Pimpalgaon', 8.0, 'Red Onions, Wheat', '2023-05-18'],
      ['Sunita More', '+91 98221 33003', 'Lasalgaon', 5.2, 'Onions, Maize', '2023-06-01'],
      ['Ganesh Pawar', '+91 98221 44004', 'Niphad', 9.0, 'Soybean, Wheat', '2023-07-22']
    ];
    for (const m of members) {
      db.prepare(`
        INSERT INTO fpo_members (fpo_id, farmer_name, contact, village, land_size_acres, crops, joined_date)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(fpoRecord.id, m[0], m[1], m[2], m[3], m[4], m[5]);
    }
  }

  // 4. Logistics: GreenRoute Agri Transport
  let logisticsUser = db.prepare("SELECT * FROM users WHERE username = 'greenroute_logistics'").get();
  if (!logisticsUser) {
    const res = db.prepare(`
      INSERT INTO users (username, password, role, full_name, phone, email, location, is_verified, avatar_url)
      VALUES ('greenroute_logistics', 'trans123', 'logistics', 'Vikram Singh (GreenRoute)', '+91 98290 87654', 'dispatch@greenrouteagri.com', 'Jaipur, Rajasthan', 1, 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150')
    `).run();
    logisticsUser = { id: res.lastInsertRowid };

    const partRes = db.prepare(`
      INSERT INTO logistics_partners (user_id, company_name, fleet_size, service_areas, base_rate_per_km)
      VALUES (?, 'GreenRoute Agri Logistics & Cold Chain', 18, 'North & Western India (Punjab, Haryana, Rajasthan, Gujarat, Maharashtra)', 32)
    `).run(logisticsUser.id);
    const partnerId = partRes.lastInsertRowid;

    // Seed fleet vehicles
    const vehicles = [
      ['Mini Truck (Tata Ace)', 'RJ-14-GA-4821', 1.5, 'Driver XYZ 1', '+91 98291 00111', 22, 'available'],
      ['Standard Truck (10 Ton)', 'RJ-14-GB-9902', 10.0, 'Driver XYZ 2', '+91 98292 00222', 34, 'available'],
      ['Heavy Truck (25 Ton)', 'RJ-14-GC-3341', 25.0, 'Driver XYZ 3', '+91 98293 00333', 48, 'on_trip'],
      ['Refrigerated Van (Cold Chain)', 'RJ-14-RF-1212', 4.5, 'Driver XYZ 4', '+91 98294 00444', 40, 'available']
    ];
    for (const v of vehicles) {
      db.prepare(`
        INSERT INTO logistics_vehicles (partner_id, vehicle_type, vehicle_number, capacity_tonnes, driver_name, driver_phone, rate_per_km, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(partnerId, v[0], v[1], v[2], v[3], v[4], v[5], v[6]);
    }
  }

  // Seed Products if none exist
  const prodCount = db.prepare("SELECT count(*) as count FROM products").get().count;
  if (prodCount === 0) {
    const productsData = [
      {
        seller_id: farmerUser.id,
        seller_role: 'farmer',
        crop_name: 'Sharbati Wheat (Golden Grain)',
        category: 'Cereals & Grains',
        variety: 'C-306 Sharbati',
        description: 'Naturally grown premium grade Sharbati wheat from the black fertile soil of central India. Rich in protein with superior rotimaking quality.',
        quantity: 180,
        unit: 'quintal',
        price_per_unit: 2650,
        harvest_date: '2026-03-25',
        expected_delivery_date: '2026-04-05',
        quality_grade: 'Grade A',
        farming_method: 'Organic',
        pickup_location: 'Anand APMC Mandi Yard, Gujarat',
        images: JSON.stringify([
          'https://images.unsplash.com/photo-1574323347407-f5e1ad6d020b?w=600&auto=format&fit=crop',
          'https://images.unsplash.com/photo-1509316975850-ff9c5deb0cd9?w=600&auto=format&fit=crop'
        ]),
        status: 'active',
        is_fpo_aggregated: 0,
        source_farm_count: 1
      },
      {
        seller_id: farmerUser.id,
        seller_role: 'farmer',
        crop_name: 'Basmati Rice (1121 Extra Long)',
        category: 'Cereals & Grains',
        variety: 'Pusa Basmati 1121',
        description: 'Exquisite aged basmati rice known for its distinct aromatic fragrance and elongated grain length up to 8.4mm after cooking.',
        quantity: 120,
        unit: 'quintal',
        price_per_unit: 4800,
        harvest_date: '2025-11-15',
        expected_delivery_date: '2025-12-01',
        quality_grade: 'Premium Export',
        farming_method: 'Conventional',
        pickup_location: 'Karnal Mandi Gate 2, Haryana',
        images: JSON.stringify([
          'https://images.unsplash.com/photo-1586201375761-83865001e31c?w=600&auto=format&fit=crop',
          'https://images.unsplash.com/photo-1536304929831-ee1ca9d44906?w=600&auto=format&fit=crop'
        ]),
        status: 'active',
        is_fpo_aggregated: 0,
        source_farm_count: 1
      },
      {
        seller_id: fpoUser ? fpoUser.id : farmerUser.id,
        seller_role: 'fpo',
        crop_name: 'Nashik Red Onions (Export Quality)',
        category: 'Fruits & Vegetables',
        variety: 'Agri-found Light Red',
        description: 'Collective high-grade harvest aggregated from 14 verified FPO farmer members. Sun-cured with thick skin for high shelf-life, ideal for wholesale & export.',
        quantity: 450,
        unit: 'quintal',
        price_per_unit: 1950,
        harvest_date: '2026-02-28',
        expected_delivery_date: '2026-03-10',
        quality_grade: 'Grade A',
        farming_method: 'Conventional',
        pickup_location: 'Lasalgaon FPO Hub, Nashik, Maharashtra',
        images: JSON.stringify([
          'https://images.unsplash.com/photo-1508747703725-719777637510?w=600&auto=format&fit=crop',
          'https://images.unsplash.com/photo-1618512496248-a07fe83aa8cb?w=600&auto=format&fit=crop'
        ]),
        status: 'active',
        is_fpo_aggregated: 1,
        source_farm_count: 14
      },
      {
        seller_id: farmerUser.id,
        seller_role: 'farmer',
        crop_name: 'Yellow Maize (Hybrid Corn)',
        category: 'Cereals & Grains',
        variety: 'Pioneer P3396',
        description: 'Clean, dried hybrid yellow maize with moisture below 13.5%. Ideal for poultry feed, starch manufacturing, and industrial food processing.',
        quantity: 320,
        unit: 'quintal',
        price_per_unit: 2150,
        harvest_date: '2026-01-20',
        expected_delivery_date: '2026-02-05',
        quality_grade: 'Grade A',
        farming_method: 'Conventional',
        pickup_location: 'Davanagere APMC Yard, Karnataka',
        images: JSON.stringify([
          'https://images.unsplash.com/photo-1551754655-cd27e38d2076?w=600&auto=format&fit=crop'
        ]),
        status: 'active',
        is_fpo_aggregated: 0,
        source_farm_count: 1
      },
      {
        seller_id: farmerUser.id,
        seller_role: 'farmer',
        crop_name: 'Black Mustard Seed (Sarson)',
        category: 'Oilseeds',
        variety: 'Giriraj Mustard',
        description: 'High-oil content (42%+) black mustard seeds harvested fresh from organic-certified farms. Ideal for cold-pressed oil extraction.',
        quantity: 95,
        unit: 'quintal',
        price_per_unit: 5400,
        harvest_date: '2026-03-15',
        expected_delivery_date: '2026-03-28',
        quality_grade: 'Grade A',
        farming_method: 'Organic',
        pickup_location: 'Alwar Krishi Upaj Mandi, Rajasthan',
        images: JSON.stringify([
          '/mustard-seeds.svg'
        ]),
        status: 'active',
        is_fpo_aggregated: 0,
        source_farm_count: 1
      },
      {
        seller_id: farmerUser.id,
        seller_role: 'farmer',
        crop_name: 'Table Potatoes (Kufri Jyoti)',
        category: 'Fruits & Vegetables',
        variety: 'Kufri Jyoti Large 45mm+',
        description: 'Freshly harvested large table potatoes with firm yellow flesh and low sugar content. Direct farm storage, zero sprout growth.',
        quantity: 500,
        unit: 'quintal',
        price_per_unit: 1350,
        harvest_date: '2026-02-10',
        expected_delivery_date: '2026-02-25',
        quality_grade: 'Grade A',
        farming_method: 'Conventional',
        pickup_location: 'Agra Cold Storage Cluster, Uttar Pradesh',
        images: JSON.stringify([
          'https://images.unsplash.com/photo-1518977676601-b53f82aba655?w=600&auto=format&fit=crop'
        ]),
        status: 'active',
        is_fpo_aggregated: 0,
        source_farm_count: 1
      },
      {
        seller_id: fpoUser ? fpoUser.id : farmerUser.id,
        seller_role: 'fpo',
        crop_name: 'Roma Red Tomatoes (Hybrid Fresh)',
        category: 'Fruits & Vegetables',
        variety: 'Abhinav Hybrid Red',
        description: 'Uniform oval-shaped deep red tomatoes harvested at breaker stage for prolonged shelf life. Sorted and graded through optical FPO packhouse.',
        quantity: 220,
        unit: 'quintal',
        price_per_unit: 1450,
        harvest_date: '2026-04-02',
        expected_delivery_date: '2026-04-08',
        quality_grade: 'Grade A',
        farming_method: 'Natural Farming',
        pickup_location: 'Dindori Agri Cluster, Nashik, Maharashtra',
        images: JSON.stringify([
          'https://images.unsplash.com/photo-1592924357228-91a4daadcfea?w=600&auto=format&fit=crop'
        ]),
        status: 'active',
        is_fpo_aggregated: 1,
        source_farm_count: 8
      },
      {
        seller_id: farmerUser.id,
        seller_role: 'farmer',
        crop_name: 'Raw Cotton Bales (Shankar-6)',
        category: 'Cash Crops',
        variety: 'Shankar-6 Long Staple (28-29mm)',
        description: 'Prime quality Shankar-6 raw cotton with low trash content (<3%) and high micronaire value (3.8 - 4.2). Direct from ginneries in Rajkot.',
        quantity: 150,
        unit: 'quintal',
        price_per_unit: 7200,
        harvest_date: '2025-12-20',
        expected_delivery_date: '2026-01-10',
        quality_grade: 'Premium Export',
        farming_method: 'Conventional',
        pickup_location: 'Rajkot Cotton Mandi, Gujarat',
        images: JSON.stringify([
          'https://images.unsplash.com/photo-1606041008023-472dfb5e530f?w=600&auto=format&fit=crop'
        ]),
        status: 'active',
        is_fpo_aggregated: 0,
        source_farm_count: 1
      }
    ];

    const insertProd = db.prepare(`
      INSERT INTO products (
        seller_id, seller_role, crop_name, category, variety, description, quantity, unit,
        price_per_unit, harvest_date, expected_delivery_date, quality_grade, farming_method,
        pickup_location, images, status, is_fpo_aggregated, source_farm_count
      ) VALUES (
        @seller_id, @seller_role, @crop_name, @category, @variety, @description, @quantity, @unit,
        @price_per_unit, @harvest_date, @expected_delivery_date, @quality_grade, @farming_method,
        @pickup_location, @images, @status, @is_fpo_aggregated, @source_farm_count
      )
    `);

    productsData.forEach(p => insertProd.run(p));
  }

  // Ensure Black Mustard Seed uses local working image
  db.prepare("UPDATE products SET images = ? WHERE crop_name LIKE '%Black Mustard Seed%'").run(JSON.stringify(['/mustard-seeds.svg']));

  // Seed Market Prices (AGMARKNET & eNAM benchmark data)
  const priceCount = db.prepare("SELECT count(*) as count FROM market_prices").get().count;
  if (priceCount < 10) {
    db.prepare("DELETE FROM market_prices").run();
    const marketRates = [
      { crop_name: 'Tomato (Roma & Hybrid Red)', category: 'Fruits & Vegetables', mandi_name: 'Azadpur Mandi', state: 'Delhi', min: 1250, max: 1700, modal: 1480, trend: 'down', pct: -2.5, date: '2026-04-14' },
      { crop_name: 'Tomato (Local Desi Fresh)', category: 'Fruits & Vegetables', mandi_name: 'Dindori APMC', state: 'Maharashtra', min: 1180, max: 1550, modal: 1360, trend: 'stable', pct: 0.0, date: '2026-04-14' },
      { crop_name: 'Sharbati Wheat (Grade A)', category: 'Cereals & Grains', mandi_name: 'Sehore Mandi', state: 'Madhya Pradesh', min: 2550, max: 3150, modal: 2820, trend: 'up', pct: 3.1, date: '2026-04-14' },
      { crop_name: 'Milling Wheat (Lokwan)', category: 'Cereals & Grains', mandi_name: 'Khanna Mandi', state: 'Punjab', min: 2420, max: 2780, modal: 2620, trend: 'up', pct: 2.4, date: '2026-04-14' },
      { crop_name: 'Basmati Rice (Pusa 1121)', category: 'Cereals & Grains', mandi_name: 'Karnal APMC', state: 'Haryana', min: 4450, max: 5200, modal: 4850, trend: 'up', pct: 1.2, date: '2026-04-14' },
      { crop_name: 'Nashik Red Onion', category: 'Fruits & Vegetables', mandi_name: 'Lasalgaon Mandi', state: 'Maharashtra', min: 1650, max: 2150, modal: 1920, trend: 'up', pct: 4.2, date: '2026-04-14' },
      { crop_name: 'Table Potato (Kufri Jyoti)', category: 'Fruits & Vegetables', mandi_name: 'Agra Mandi', state: 'Uttar Pradesh', min: 1150, max: 1480, modal: 1320, trend: 'stable', pct: 0.5, date: '2026-04-14' },
      { crop_name: 'Yellow Maize (Hybrid Corn)', category: 'Cereals & Grains', mandi_name: 'Davanagere APMC', state: 'Karnataka', min: 1980, max: 2280, modal: 2140, trend: 'down', pct: -1.2, date: '2026-04-14' },
      { crop_name: 'Black Mustard Seed', category: 'Oilseeds', mandi_name: 'Alwar Mandi', state: 'Rajasthan', min: 5200, max: 5700, modal: 5450, trend: 'up', pct: 2.0, date: '2026-04-14' },
      { crop_name: 'Raw Cotton (Shankar-6)', category: 'Cash Crops', mandi_name: 'Rajkot Yard', state: 'Gujarat', min: 6950, max: 7500, modal: 7220, trend: 'up', pct: 1.8, date: '2026-04-14' }
    ];

    const insertPrice = db.prepare(`
      INSERT INTO market_prices (crop_name, category, mandi_name, state, min_price, max_price, modal_price, trend, trend_percentage, date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    marketRates.forEach(r => insertPrice.run(r.crop_name, r.category, r.mandi_name, r.state, r.min, r.max, r.modal, r.trend, r.pct, r.date));
  }

  // Seed sample Orders & Deliveries
  const orderCount = db.prepare("SELECT count(*) as count FROM orders").get().count;
  if (orderCount === 0 && buyerUser && farmerUser) {
    const firstProd = db.prepare("SELECT * FROM products LIMIT 1").get();
    if (firstProd) {
      const orderRes = db.prepare(`
        INSERT INTO orders (
          order_number, buyer_id, seller_id, product_id, crop_name, quantity, unit,
          unit_price, subtotal, logistics_fee, total_amount, payment_method, payment_status,
          order_status, delivery_address, buyer_notes, logistics_partner_id
        ) VALUES (
          'ORD-2026-8819', ?, ?, ?, ?, 25, ?,
          ?, ?, 1800, ?, 'Cash on Delivery / Offline', 'Pending',
          'In Transit', 'Azadpur Food Processing Plant, Sector 18, Rohini, New Delhi',
          'Urgent procurement for mill processing batch.', 1
        )
      `).run(
        buyerUser.id,
        firstProd.seller_id,
        firstProd.id,
        firstProd.crop_name,
        firstProd.unit,
        firstProd.price_per_unit,
        25 * firstProd.price_per_unit,
        25 * firstProd.price_per_unit + 1800
      );

      const orderId = orderRes.lastInsertRowid;

      // Seed delivery tracking for this order
      db.prepare(`
        INSERT INTO deliveries (
          order_id, partner_id, vehicle_id, pickup_address, drop_address,
          distance_km, est_cost, status, estimated_delivery_time, tracking_notes
        ) VALUES (
          ?, 1, 2, 'Anand APMC Mandi Yard, Gujarat',
          'Azadpur Food Processing Plant, Rohini, New Delhi',
          980, 1800, 'In Transit', 'Today, 6:00 PM',
          'Vehicle crossed Gurgaon Toll Plaza. Driver Baldev Gurjar en route to Azadpur.'
        )
      `).run(orderId);

      // Seed completed order
      const order2Res = db.prepare(`
        INSERT INTO orders (
          order_number, buyer_id, seller_id, product_id, crop_name, quantity, unit,
          unit_price, subtotal, logistics_fee, total_amount, payment_method, payment_status,
          order_status, delivery_address, buyer_notes, logistics_partner_id
        ) VALUES (
          'ORD-2026-7241', ?, ?, ?, 'Table Potatoes (Kufri Jyoti)', 40, 'quintal',
          1350, 54000, 2400, 56400, 'Direct Bank Transfer (Demo)', 'Paid',
          'Delivered', 'Apex Cold Storage Warehouse 4, Delhi Gate',
          'Quality inspection completed at warehouse gate.', 1
        )
      `).run(buyerUser.id, firstProd.seller_id, firstProd.id);

      db.prepare(`
        INSERT INTO deliveries (
          order_id, partner_id, vehicle_id, pickup_address, drop_address,
          distance_km, est_cost, status, estimated_delivery_time, tracking_notes
        ) VALUES (
          ?, 1, 1, 'Agra Cold Storage Cluster, Uttar Pradesh',
          'Apex Cold Storage Warehouse 4, Delhi Gate',
          210, 2400, 'Delivered', 'Delivered yesterday',
          'Successfully unloaded and verified by quality manager.'
        )
      `).run(order2Res.lastInsertRowid);
    }
  }

  // Seed sample Bulk Purchase Request
  const bulkCount = db.prepare("SELECT count(*) as count FROM bulk_requests").get().count;
  if (bulkCount === 0 && buyerUser) {
    const bulkRes = db.prepare(`
      INSERT INTO bulk_requests (
        buyer_id, crop_name, required_quantity, unit, target_price_per_unit,
        delivery_location, needed_by_date, status, additional_notes
      ) VALUES (
        ?, 'Wheat (Milling Grade)', 500, 'quintal', 2550,
        'Apex Flour Mills, Ghaziabad Industrial Area, NCR', '2026-05-15', 'open',
        'Looking for clean Sharbati or Lokwan wheat with moisture below 12%. Direct farmer or FPO quotes preferred.'
      )
    `).run(buyerUser.id);

    // Seed quote on this request
    if (farmerUser) {
      db.prepare(`
        INSERT INTO bulk_quotes (
          request_id, seller_id, offered_price, offered_quantity, message, status
        ) VALUES (
          ?, ?, 2600, 200, 'Can supply 200 quintals from our certified farms in Anand with test certificate.', 'pending'
        )
      `).run(bulkRes.lastInsertRowid, farmerUser.id);
    }
  }

  console.log("✅ AgriConnect Database Initialized and Seeded Successfully.");
}

module.exports = {
  db,
  initDatabase
};
