const express = require("express");
const http = require("http");
const https = require("https");
const cors = require("cors");
const { Server } = require("socket.io");
const Database = require("better-sqlite3");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

const PORT = process.env.PORT || 4001;

// Middleware
app.use(cors());
app.use(express.json());

// Auth Check Middleware (Simplified)
const checkAuth = (req, res, next) => {
    // In a real app, use sessions or JWT. 
    // For this demo, we'll check for a simple 'authenticated' header or cookie.
    // For simplicity, we well handle auth on the frontend by redirecting index.html to login.html
    next();
};

app.use(express.static("public"));

// Database initialization
const { db, initDatabase } = require("./database");
initDatabase();

// --- Weather API Configuration ---
const WEATHER_API_KEY = "fe41cd8b7bffa34581a64cf558097457";
const LATITUDE = "31.2"; // Lovely Professional University Lat
const LONGITUDE = "75.7"; // Lovely Professional University Lon
const WEATHER_URL = `https://api.openweathermap.org/data/2.5/forecast?lat=${LATITUDE}&lon=${LONGITUDE}&appid=${WEATHER_API_KEY}&units=metric`;

// Ensure the table schema includes all necessary columns (sensor + AI)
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

db.prepare(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE,
    password TEXT
  )
`).run();

// Seed admin user if none exists
const userCount = db.prepare("SELECT count(*) as count FROM users").get().count;
if (userCount === 0) {
    db.prepare("INSERT INTO users (username, password) VALUES (?, ?)").run("admin", "admin123");
}


// --- Function to fetch and process 5-Day forecast ---
let cachedWeather = null;
let lastWeatherFetchTs = 0;
const WEATHER_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

async function fetchWeatherForecast() {
    if (cachedWeather && (Date.now() - lastWeatherFetchTs) < WEATHER_CACHE_TTL_MS) {
        return cachedWeather;
    }
    try {
        const response = await fetch(WEATHER_URL);
        if (!response.ok) {
            const errorText = await response.text();
            console.error(`API Fetch Error: ${response.status} - ${errorText}`);
            throw new Error(`API fetch failed with status ${response.status}`);
        }

        const data = await response.json();

        if (!data || !data.list || data.list.length === 0) {
            throw new Error("Invalid or empty weather data received.");
        }

        const dailyForecasts = {};
        let maxRainChance24h = 0;

        data.list.forEach((entry, index) => {
            const date = new Date(entry.dt * 1000);
            const dayKey = date.toISOString().split('T')[0];
            const pop = Math.round(entry.pop * 100);
            const description = entry.weather[0].main;

            if (index < 8) {
                if (pop > maxRainChance24h) {
                    maxRainChance24h = pop;
                }
            }

            if (!dailyForecasts[dayKey]) {
                dailyForecasts[dayKey] = {
                    date: date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
                    minTemp: entry.main.temp_min,
                    maxTemp: entry.main.temp_max,
                    maxRainChance: pop,
                    conditions: description,
                    descriptionCount: { [description]: 1 }
                };
            } else {
                dailyForecasts[dayKey].minTemp = Math.min(dailyForecasts[dayKey].minTemp, entry.main.temp_min);
                dailyForecasts[dayKey].maxTemp = Math.max(dailyForecasts[dayKey].maxTemp, entry.main.temp_max);
                dailyForecasts[dayKey].maxRainChance = Math.max(dailyForecasts[dayKey].maxRainChance, pop);

                if (dailyForecasts[dayKey].descriptionCount[description]) {
                    dailyForecasts[dayKey].descriptionCount[description]++;
                } else {
                    dailyForecasts[dayKey].descriptionCount[description] = 1;
                }
            }
        });

        // Determine the single dominant condition for each day
        Object.keys(dailyForecasts).forEach(dayKey => {
            const counts = dailyForecasts[dayKey].descriptionCount;
            let dominantCondition = '';
            let maxCount = 0;
            for (const desc in counts) {
                if (counts[desc] > maxCount) {
                    maxCount = counts[desc];
                    dominantCondition = desc;
                }
            }
            dailyForecasts[dayKey].conditions = dominantCondition;
            delete dailyForecasts[dayKey].descriptionCount;
        });

        // Get today's date key to filter it out
        const today = new Date().toISOString().split('T')[0];

        // Filter out today and get next 5 days, sorted by date
        const forecastArray = Object.keys(dailyForecasts)
            .filter(dayKey => dayKey > today) // Skip today, only future dates
            .sort() // Sort chronologically
            .slice(0, 5) // Take first 5 days
            .map(dayKey => dailyForecasts[dayKey]); // Convert back to objects

        cachedWeather = {
            rainChance24h: maxRainChance24h,
            fiveDayForecast: forecastArray
        };
        lastWeatherFetchTs = Date.now();
        return cachedWeather;

    } catch (error) {
        console.error("Error fetching weather data:", error.message);
        return {
            rainChance24h: 0,
            fiveDayForecast: []
        };
    }
}


// ---------------- API: Readings (Final Consolidated Logic) ----------------

async function processAndSaveSensorReading({ temperature, humidity, soil, rain, crop = "Crop" }) {
    const sensorSoil = parseInt(soil);

    // 1. Fetch external weather data
    const weatherData = await fetchWeatherForecast();
    const { rainChance24h, fiveDayForecast } = weatherData;

    let finalWaterSuggestion;

    // Determine Max 5-Day Rain Chance
    let maxRainChance5Day = 0;
    if (fiveDayForecast && fiveDayForecast.length > 0) {
        fiveDayForecast.forEach(day => {
            if (day.maxRainChance > maxRainChance5Day) {
                maxRainChance5Day = day.maxRainChance;
            }
        });
    }

    // --- START WATER SUGGESTION LOGIC (FIXED PRIORITY) ---

    // Logic 1A: PRIORITY CHECK - LIVE RAIN SENSOR (MUST BE FIRST)
    if (rain === "RAIN") {
        // Clear message indicating rain is detected and no watering is needed
        finalWaterSuggestion = `🌧️ **Rain Detected by Sensor!** 💧 DO NOT water - natural rainfall is occurring. Soil moisture will increase naturally.`;
    }

    // Logic 1B: Soil too wet (Override everything if soil is saturated)
    else if (sensorSoil > 75) {
        finalWaterSuggestion = `🚫 Soil too wet (${sensorSoil}%). **Stop watering immediately** to prevent root rot.`;
    }

    // Logic 2: Immediate Forecast Risk
    else if (rainChance24h >= 65) {
        finalWaterSuggestion = `☔ Heavy rain predicted today (${rainChance24h}%) - **STOP ALL IRRIGATION NOW**.`;
    }

    // Logic 3: Long-term Dry Spell
    else if (maxRainChance5Day <= 10) {
        if (sensorSoil < 40) {
            finalWaterSuggestion = `☀️ No significant rain predicted for 5 days. **CRITICALLY LOW SOIL (${sensorSoil}%)**. Initiate daily irrigation for ${crop}.`;
        } else {
            finalWaterSuggestion = `☀️ Low probability of rain (max ${maxRainChance5Day}%) for 5 days. **Plan to water daily** or as needed for ${crop}.`;
        }
    }

    // Logic 4: Moderate Risk
    else if (rainChance24h >= 25 && sensorSoil < 40) {
        finalWaterSuggestion = `🌧️ Light rain predicted (${rainChance24h}%). Soil is a bit dry. **Monitor closely and hold off on heavy irrigation**.`;
    }

    // Logic 5: Soil Critically Dry (Default irrigation action)
    else if (sensorSoil < 30) {
        finalWaterSuggestion = `💧 Soil critically dry (${sensorSoil}%). **IRRIGATE NOW!**`;
    }

    // Final case: Normal Conditions
    else {
        finalWaterSuggestion = `☀️ Conditions normal. Soil moisture is adequate (${sensorSoil}%).`;
    }
    // --- END WATER SUGGESTION LOGIC ---

    // --- START CROP SUGGESTION LOGIC ---
    let suggestedCrop = "";
    const temp = parseFloat(temperature);
    const hum = parseFloat(humidity);

    // Debug logging to see actual values
    console.log(`📊 Crop Calc: Temp=${temp}°C, Humidity=${hum}%, Soil=${sensorSoil}%`);

    // Crop selection based on temperature and humidity conditions (prioritized)
    // Check extreme conditions first
    if (temp > 35 && hum < 50) {
        suggestedCrop = "🌵 Drought-resistant crops (Millets, Sorghum)";
    }
    else if (temp >= 30 && hum >= 80) {
        suggestedCrop = "� Tropical crops (Tomato, Cucumber, Peppers)";
    }
    else if (temp >= 25 && temp <= 35 && hum >= 60 && hum <= 85) {
        suggestedCrop = "🌽 Rice, Maize, Cotton - Ideal warm and humid";
    }
    else if (temp >= 20 && temp <= 32 && hum >= 45 && hum <= 75) {
        suggestedCrop = "🌾 Wheat, Barley, Vegetables - Moderate conditions";
    }
    else if (temp >= 12 && temp < 25 && hum >= 35 && hum <= 65) {
        suggestedCrop = "🥕 Root Vegetables (Potato, Carrot, Onion)";
    }
    else if (temp < 18 && hum > 65) {
        suggestedCrop = "� Leafy Greens (Spinach, Lettuce)";
    }
    else {
        suggestedCrop = `🌱 General purpose crops (Mixed vegetables)`;
    }

    console.log(`✅ Suggested Crop: ${suggestedCrop}`);

    // --- END CROP SUGGESTION LOGIC ---

    // --- START DISEASE RISK ASSESSMENT ---
    let diseaseRisk = "";
    let riskLevel = 0; // 0 = Low, 1 = Moderate, 2 = High

    // High humidity increases fungal disease risk
    if (hum > 80) {
        riskLevel = Math.max(riskLevel, 2);
        diseaseRisk = `🚨 **HIGH RISK** - Fungal diseases (Blight, Mildew, Rust) due to high humidity (${hum}%). Apply fungicides preventively.`;
    } else if (hum > 70 && temp > 25) {
        riskLevel = Math.max(riskLevel, 2);
        diseaseRisk = `🚨 **HIGH RISK** - Warm & humid conditions favor bacterial and fungal infections. Monitor crops closely.`;
    } else if (hum > 60 && temp > 30) {
        riskLevel = Math.max(riskLevel, 1);
        diseaseRisk = `⚡ **MODERATE RISK** - Conditions may support disease development. Ensure good air circulation.`;
    } else if (sensorSoil > 80 && hum > 70) {
        riskLevel = Math.max(riskLevel, 2);
        diseaseRisk = `🚨 **HIGH RISK** - Waterlogged soil + high humidity = Root rot & fungal diseases. Improve drainage immediately!`;
    } else if (rain === "RAIN" && hum > 75) {
        riskLevel = Math.max(riskLevel, 1);
        diseaseRisk = `⚡ **MODERATE RISK** - Rainy conditions may spread fungal spores. Post-rain monitoring needed.`;
    } else if (temp < 15 && hum > 80) {
        riskLevel = Math.max(riskLevel, 1);
        diseaseRisk = `⚡ **MODERATE RISK** - Cold and wet conditions may cause downy mildew. Ensure proper ventilation.`;
    } else if (hum < 40) {
        diseaseRisk = `🛡️ **LOW RISK** - Dry conditions limit fungal growth. Monitor for pest activity instead.`;
    } else {
        diseaseRisk = `🛡️ **LOW RISK** - Environmental conditions are favorable. Maintain regular crop monitoring.`;
    }
    // --- END DISEASE RISK ASSESSMENT ---



    // The database 'recommendation' column now stores the final watering suggestion
    db.prepare(
        `INSERT INTO sensor_data (temperature, humidity, soil, rain, recommendation, crop, disease)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(temp, hum, sensorSoil, rain, finalWaterSuggestion, suggestedCrop, diseaseRisk);

    // Prepare data for Socket.io broadcast
    const data = {
        temperature: temp, humidity: hum, soil: sensorSoil, rain,
        recommendation: finalWaterSuggestion, // This is the final Water Suggestion
        crop: suggestedCrop,  // Dynamic crop suggestion based on conditions
        disease: diseaseRisk, // Dynamic disease risk assessment
        rain_chance: rainChance24h,
        five_day_forecast: fiveDayForecast,
        ts: new Date().toISOString()
    };

    io.emit("reading", data);
    return data;
}

app.post("/api/readings", async (req, res) => {
    console.log("📥 Incoming sensor data:", req.body);
    const { temperature, humidity, soil, rain, crop } = req.body;

    if (temperature === undefined || humidity === undefined || soil === undefined || rain === undefined) {
        return res.status(400).json({ error: "Missing sensor fields" });
    }

    await processAndSaveSensorReading({ temperature, humidity, soil, rain, crop });
    res.json({ status: "ok" });
});

// ---------------- ThingSpeak Auto-Sync ----------------
const THINGSPEAK_CHANNEL_ID = process.env.THINGSPEAK_CHANNEL_ID || "3208758";
const THINGSPEAK_READ_KEY = process.env.THINGSPEAK_READ_KEY || "M2JUV4AJBEGO2P5R";
let lastThingSpeakEntryId = null;

function syncFromThingSpeak() {
    const url = `https://api.thingspeak.com/channels/${THINGSPEAK_CHANNEL_ID}/feeds/last.json?api_key=${THINGSPEAK_READ_KEY}`;
    https.get(url, (resp) => {
        let raw = "";
        resp.on("data", chunk => raw += chunk);
        resp.on("end", async () => {
            try {
                if (resp.statusCode !== 200) return;
                const feed = JSON.parse(raw);
                if (!feed || !feed.entry_id || feed.entry_id === lastThingSpeakEntryId) return;

                const soil = parseInt(feed.field1);
                const rainVal = parseFloat(feed.field2);
                const temperature = parseFloat(feed.field3);
                const humidity = parseFloat(feed.field4);

                if ([soil, rainVal, temperature, humidity].some(Number.isNaN)) return;

                lastThingSpeakEntryId = feed.entry_id;
                const rain = rainVal >= 50 ? "RAIN" : "NO RAIN";
                console.log(`☁️ Synced ThingSpeak entry #${feed.entry_id}: T=${temperature}°C H=${humidity}% Soil=${soil}% Rain=${rain}`);
                await processAndSaveSensorReading({ temperature, humidity, soil, rain });
            } catch (err) {
                console.error("ThingSpeak sync parse error:", err.message);
            }
        });
    }).on("error", (err) => {
        console.error("ThingSpeak sync error:", err.message);
    });
}

setInterval(syncFromThingSpeak, 5000);
setTimeout(syncFromThingSpeak, 1000);


// ---------------- Other API endpoints ----------------

// Latest value - Updated to include forecast data
app.get("/api/latest", async (req, res) => {
    const row = db
        .prepare("SELECT * FROM sensor_data ORDER BY id DESC LIMIT 1")
        .get();

    const weatherData = await fetchWeatherForecast();

    if (row) {
        row.rain_chance = weatherData.rainChance24h;
        row.five_day_forecast = weatherData.fiveDayForecast;

        // Recalculate crop suggestion dynamically
        const temp = parseFloat(row.temperature);
        const hum = parseFloat(row.humidity);
        const sensorSoil = parseInt(row.soil);
        const rain = row.rain;

        // --- RECALCULATE WATER SUGGESTION ---
        let finalWaterSuggestion = "";
        let maxRainChance5Day = 0;
        if (weatherData.fiveDayForecast) {
            weatherData.fiveDayForecast.forEach(day => {
                if (day.maxRainChance > maxRainChance5Day) maxRainChance5Day = day.maxRainChance;
            });
        }

        if (rain === "RAIN") {
            finalWaterSuggestion = `�️ **Rain Detected by Sensor!** 💧 DO NOT water - natural rainfall is occurring. Soil moisture will increase naturally.`;
        } else if (sensorSoil > 75) {
            finalWaterSuggestion = `🚫 Soil too wet (${sensorSoil}%). **Stop watering immediately** to prevent root rot.`;
        } else if (weatherData.rainChance24h >= 65) {
            finalWaterSuggestion = `☔ Heavy rain predicted today (${weatherData.rainChance24h}%) - **STOP ALL IRRIGATION NOW**.`;
        } else if (maxRainChance5Day <= 10) {
            if (sensorSoil < 40) {
                finalWaterSuggestion = `☀️ No significant rain predicted for 5 days. **CRITICALLY LOW SOIL (${sensorSoil}%)**.`;
            } else {
                finalWaterSuggestion = `☀️ Low probability of rain (max ${maxRainChance5Day}%) for 5 days. Plan to water as needed.`;
            }
        } else if (weatherData.rainChance24h >= 25 && sensorSoil < 40) {
            finalWaterSuggestion = `🌧️ Light rain predicted (${weatherData.rainChance24h}%). Soil is a bit dry. Monitor closely.`;
        } else if (sensorSoil < 30) {
            finalWaterSuggestion = `💧 Soil critically dry (${sensorSoil}%). **IRRIGATE NOW!**`;
        } else {
            finalWaterSuggestion = `☀️ Conditions normal. Soil moisture is adequate (${sensorSoil}%).`;
        }

        // --- RECALCULATE CROP SUGGESTION ---
        let suggestedCrop = "";
        if (temp > 35 && hum < 50) {
            suggestedCrop = "🌵 Drought-resistant crops (Millets, Sorghum)";
        } else if (temp >= 30 && hum >= 80) {
            suggestedCrop = "� Tropical crops (Tomato, Cucumber, Peppers)";
        } else if (temp >= 25 && temp <= 35 && hum >= 60 && hum <= 85) {
            suggestedCrop = "🌽 Rice, Maize, Cotton";
        } else if (temp >= 20 && temp <= 32 && hum >= 45 && hum <= 75) {
            suggestedCrop = "🌾 Wheat, Barley, Vegetables";
        } else if (temp >= 12 && temp < 25 && hum >= 35 && hum <= 65) {
            suggestedCrop = "🥕 Root Vegetables (Potato, Carrot, Onion)";
        } else if (temp < 18 && hum > 65) {
            suggestedCrop = "� Leafy Greens (Spinach, Lettuce)";
        } else {
            suggestedCrop = `🌱 General purpose crops (Mixed vegetables)`;
        }

        // --- RECALCULATE DISEASE RISK ---
        let diseaseRisk = "";
        if (hum > 80) {
            diseaseRisk = `🚨 **HIGH RISK** - Fungal diseases (Blight, Mildew, Rust) due to high humidity (${hum}%). Apply fungicides preventively.`;
        } else if (hum > 70 && temp > 25) {
            diseaseRisk = `🚨 **HIGH RISK** - Warm & humid conditions favor bacterial and fungal infections. Monitor crops closely.`;
        } else if (hum > 60 && temp > 30) {
            diseaseRisk = `⚡ **MODERATE RISK** - Conditions may support disease development. Ensure good air circulation.`;
        } else if (sensorSoil > 80 && hum > 70) {
            diseaseRisk = `🚨 **HIGH RISK** - Waterlogged soil + high humidity = Root rot & fungal diseases. Improve drainage immediately!`;
        } else if (rain === "RAIN" && hum > 75) {
            diseaseRisk = `⚡ **MODERATE RISK** - Rainy conditions may spread fungal spores. Post-rain monitoring needed.`;
        } else if (temp < 15 && hum > 80) {
            diseaseRisk = `⚡ **MODERATE RISK** - Cold and wet conditions may cause downy mildew. Ensure proper ventilation.`;
        } else if (hum < 40) {
            diseaseRisk = `🛡️ **LOW RISK** - Dry conditions limit fungal growth. Monitor for pest activity instead.`;
        } else {
            diseaseRisk = `🛡️ **LOW RISK** - Environmental conditions are favorable. Maintain regular crop monitoring.`;
        }

        // Update the row object with recalculated values
        row.recommendation = finalWaterSuggestion;
        row.crop = suggestedCrop;
        row.disease = diseaseRisk;
    }
    res.json(row || {});
});

// Last N values (History)
app.get("/api/history", (req, res) => {
    try {
        const n = parseInt(req.query.n) || 10;
        const rows = db.prepare("SELECT * FROM sensor_data ORDER BY id DESC LIMIT ?").all(n);
        res.json(rows.reverse());
    } catch (err) {
        console.error("Error fetching history:", err);
        res.status(500).json({ error: "Failed to fetch history" });
    }
});

// CSV export - No change needed

// Export all sensor readings as CSV
app.get("/api/export", (req, res) => {
    try {
        const rows = db.prepare("SELECT * FROM sensor_data ORDER BY ts DESC").all();

        if (!rows || rows.length === 0) {
            return res.status(404).send("No data available to export");
        }

        // CSV Header - Only sensor readings
        let csv = "ID,Temperature (°C),Humidity (%),Soil Moisture (%),Rain Status,Timestamp\n";

        // Add each row - Only sensor data
        rows.forEach(row => {
            csv += `${row.id},${row.temperature},${row.humidity},${row.soil},${row.rain},${row.ts}\n`;
        });

        // Set headers for file download
        const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
        res.setHeader("Content-Type", "text/csv");
        res.setHeader("Content-Disposition", `attachment; filename="sensor_readings_${timestamp}.csv"`);
        res.send(csv);
    } catch (error) {
        console.error("Error exporting CSV:", error);
        res.status(500).send("Error exporting data");
    }
});

// Socket - No change needed

// ---------------- Authentication API ----------------

app.post("/api/signup", (req, res) => {
    const { username, password, role, full_name, phone, location } = req.body;
    console.log(`📝 Signup attempt for username: ${username}, role: ${role || 'farmer'}`);

    try {
        const stmt = db.prepare(`
            INSERT INTO users (username, password, role, full_name, phone, location, is_verified) 
            VALUES (?, ?, ?, ?, ?, ?, 1)
        `);
        const result = stmt.run(
            username,
            password,
            role || 'farmer',
            full_name || username,
            phone || '',
            location || 'India'
        );
        console.log(`✅ User registered: ${username} with ID ${result.lastInsertRowid}`);
        res.json({
            success: true,
            message: "User registered successfully",
            token: "fake-jwt-token-" + result.lastInsertRowid,
            user: {
                id: result.lastInsertRowid,
                username,
                role: role || 'farmer',
                full_name: full_name || username,
                location: location || 'India'
            }
        });
    } catch (err) {
        if (err.message.includes("UNIQUE constraint failed: users.username")) {
            console.log(`⚠️ Signup failed: Username ${username} already exists`);
            res.status(400).json({ success: false, message: "Username already exists" });
        } else {
            console.error("❌ Signup error:", err);
            res.status(500).json({ success: false, message: "Error creating user" });
        }
    }
});

app.post("/api/login", (req, res) => {
    const { username, password } = req.body;
    console.log(`🔑 Login attempt for username: ${username}`);

    const lookupUsername = (username || '').trim().toLowerCase() === 'farmer' ? 'ramesh_farmer' : (username || '').trim();
    const user = db.prepare("SELECT * FROM users WHERE username = ? OR username = ?").get((username || '').trim(), lookupUsername);

    if (user && user.password === password) {
        console.log(`✅ Login successful: ${username} (Role: ${user.role || 'farmer'})`);
        res.json({
            success: true,
            token: "fake-jwt-token-" + user.id,
            user: {
                id: user.id,
                username: user.username,
                role: user.role || 'farmer',
                full_name: user.full_name || user.username,
                phone: user.phone || '',
                location: user.location || '',
                is_verified: user.is_verified || 0,
                avatar_url: user.avatar_url || ''
            }
        });
    } else {
        console.log(`❌ Login failed: Invalid credentials for ${username}`);
        res.status(401).json({ success: false, message: "Invalid username or password" });
    }
});

// Mount AgriConnect Supply Chain & Marketplace Routes
app.use("/api", require("./routes/agriConnectRoutes"));

// Mount CropMind Disease Detection AI Routes
app.use("/api", require("./routes/diseaseRoutes"));

const { startXiaoZhiMcp } = require("./routes/xiaozhiMcp");

// Start server with automatic port fallback if port is in use
function startServer(port) {
    server.listen(port, '0.0.0.0', () => {
        console.log(`🌾 Server running → http://localhost:${port}`);
        startXiaoZhiMcp(port);
    }).on('error', (err) => {
        if (err.code === 'EADDRINUSE' && !process.env.PORT) {
            console.log(`⚠️ Port ${port} is in use, trying port ${port + 1}...`);
            startServer(port + 1);
        } else {
            console.error('Server error:', err);
        }
    });
}

startServer(PORT);
