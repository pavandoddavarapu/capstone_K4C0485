#include <ESP8266WiFi.h>
#include <ESP8266HTTPClient.h>
#include <DHT.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);

const char* WIFI_SSID = "Eliyas";
const char* WIFI_PASSWORD = "0123456789";

const String SERVER_URL = "http://10.75.55.120:4001/api/readings";

String writeAPIKey = "36DED3QJ3K1P9URX";
const char* TS_SERVER = "api.thingspeak.com";

#define SOIL_PIN A0
#define DHTPIN D4
#define DHTTYPE DHT11
#define RAIN_PIN D6

DHT dht(DHTPIN, DHTTYPE);
WiFiClient client;

unsigned long lastLocalSend = 0;
unsigned long lastThingSpeakSend = 0;
unsigned long oledTimer = 0;d
int page = 0;

String currentReco = "Initializing...";
String currentCrop = "Initializing...";
String currentDisease = "Initializing...";

void showOLED(String l1, String l2 = "", String l3 = "", String l4 = "") {
  display.clearDisplay();
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.println(l1);
  display.println(l2);
  display.println(l3);
  display.println(l4);
  display.display();
}

void sendToLocalServer(String payload) {
  if (WiFi.status() == WL_CONNECTED) {
    WiFiClient localClient;
    HTTPClient http;
    http.setTimeout(5000);
    http.begin(localClient, SERVER_URL);
    http.addHeader("Content-Type", "application/json");
    int httpResponseCode = http.POST(payload);
    Serial.println(httpResponseCode);
    http.end();
  }
}

void sendToThingSpeak(int soil, int rain, float temp, float hum) {
  if (client.connect(TS_SERVER, 80)) {
    String url = "/update?api_key=" + writeAPIKey;
    url += "&field1=" + String(soil);
    url += "&field2=" + String(rain);
    url += "&field3=" + String(temp);
    url += "&field4=" + String(hum);

    client.print(String("GET ") + url + " HTTP/1.1\r\n" +
                 "Host: api.thingspeak.com\r\n" +
                 "Connection: close\r\n\r\n");
  }
  client.stop();
}

void setup() {
  Serial.begin(115200);
  Wire.begin();

  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.setTextColor(WHITE);
  showOLED("Smart Agri", "Booting...");

  pinMode(RAIN_PIN, INPUT);
  dht.begin();

  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  showOLED("Connecting WiFi...");
  while (WiFi.status() != WL_CONNECTED) delay(300);

  showOLED("WiFi Connected", WiFi.localIP().toString());
}

void loop() {

  float temp = dht.readTemperature();
  float hum = dht.readHumidity();
  if (isnan(temp) || isnan(hum)) {
    temp = 25.0;
    hum = 60.0;
  }

  int soilRaw = analogRead(SOIL_PIN);
  int soil = constrain(map(soilRaw, 1023, 0, 0, 100), 0, 100);
  int rainPercent = (digitalRead(RAIN_PIN) == LOW) ? 100 : 0;
  String rainText = rainPercent == 100 ? "RAIN" : "NO RAIN";

  if (soil < 30) currentReco = "Soil dry - Irrigate";
  else if (soil > 75) currentReco = "Soil wet - Stop";
  else currentReco = "Soil normal";

  if (hum > 80) currentDisease = "Fungal risk";
  else if (temp > 35) currentDisease = "Heat stress";
  else currentDisease = "Low risk";

  if (temp >= 25 && hum >= 60) currentCrop = "Rice / Sugarcane";
  else if (temp >= 20) currentCrop = "Maize / Veg";
  else currentCrop = "Manual check";

  if (millis() - lastLocalSend > 4000) {
    lastLocalSend = millis();

    String body = "{"
      "\"temperature\":" + String(temp,1) + "," +
      "\"humidity\":" + String(hum,1) + "," +
      "\"soil\":" + String(soil) + "," +
      "\"rain\":\"" + rainText + "\"," +
      "\"recommendation\":\"" + currentReco + "\"," +
      "\"crop\":\"" + currentCrop + "\"," +
      "\"disease\":\"" + currentDisease + "\""
      "}";

    Serial.println(body);
    sendToLocalServer(body);
  }

  if (millis() - lastThingSpeakSend > 20000) {
    lastThingSpeakSend = millis();
    sendToThingSpeak(soil, rainPercent, temp, hum);
  }

  if (millis() - oledTimer > 3000) {
    oledTimer = millis();
    page = (page + 1) % 4;

    if (page == 0)
      showOLED("Temp: " + String(temp) + " C",
               "Hum: " + String(hum) + " %",
               "Soil: " + String(soil) + " %",
               "Rain: " + rainText);

    else if (page == 1)
      showOLED("RECOMMEND:", currentReco);

    else if (page == 2)
      showOLED("CROP:", currentCrop);

    else
      showOLED("DISEASE:", currentDisease);
  }
}
