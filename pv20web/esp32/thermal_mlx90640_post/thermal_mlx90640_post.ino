/*
  PV20 thermal camera — ESP32 + MLX90640 (32x24)  ->  HTTPS POST /api/thermal
  -------------------------------------------------------------------------
  Board   : ESP32 Dev Module (any ESP32 with Wi-Fi)
  Library : "Adafruit MLX90640" (Library Manager), ArduinoJson is NOT needed
  Wiring  : MLX90640 VIN 3V3, GND, SDA GPIO21, SCL GPIO22  (I2C address 0x33)
  Secrets : copy secrets.example.h to secrets.h and fill in Wi-Fi, URL and DEVICE_KEY
            (secrets.h is never uploaded to the web or committed)

  Every CAPTURE_MIN minutes between DAY_START_H and DAY_END_H (local time) the sketch
  averages AVG_FRAMES frames to reduce noise and sends:
     {"device":"cam1","ts":<unix s>,"w":32,"h":24,"temps":[768 values °C],"rssi":-60,"fw":"1.0"}
  The server finds hotspots, maps them to panel numbers (Settings › thermal.devices)
  and raises the HOTSPOT alarm.
*/
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <time.h>
#include <Adafruit_MLX90640.h>
#include "secrets.h"   // WIFI_SSID, WIFI_PASS, API_URL, DEVICE_KEY, DEVICE_ID

#define FW_VERSION   "1.0"
#define CAPTURE_MIN  15      // minutes between frames
#define DAY_START_H  8       // thermography needs strong sun (> ~600 W/m2)
#define DAY_END_H    16
#define AVG_FRAMES   4
#define TZ_OFFSET_S  (7 * 3600)

Adafruit_MLX90640 mlx;
static float frame[32 * 24];
static float acc[32 * 24];
unsigned long lastShot = 0;
bool firstShot = true;

void wifiConnect() {
  if (WiFi.status() == WL_CONNECTED) return;
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("WiFi");
  for (int i = 0; i < 40 && WiFi.status() != WL_CONNECTED; i++) { delay(500); Serial.print('.'); }
  Serial.println(WiFi.status() == WL_CONNECTED ? " ok" : " FAILED");
}

bool timeValid() { return time(nullptr) > 1700000000; }

int localHour() {
  time_t now = time(nullptr) + TZ_OFFSET_S;
  struct tm t; gmtime_r(&now, &t);
  return t.tm_hour;
}

bool captureAverage() {
  memset(acc, 0, sizeof(acc));
  int ok = 0;
  for (int n = 0; n < AVG_FRAMES * 2 && ok < AVG_FRAMES; n++) {
    if (mlx.getFrame(frame) != 0) { delay(100); continue; }
    bool sane = true;
    for (int i = 0; i < 768; i++) if (isnan(frame[i]) || frame[i] < -40 || frame[i] > 300) { sane = false; break; }
    if (!sane) continue;
    for (int i = 0; i < 768; i++) acc[i] += frame[i];
    ok++;
  }
  if (!ok) return false;
  for (int i = 0; i < 768; i++) acc[i] /= ok;
  return true;
}

bool postFrame() {
  String body;
  body.reserve(6000);
  body += "{\"device\":\""; body += DEVICE_ID;
  body += "\",\"ts\":"; body += timeValid() ? String((unsigned long)time(nullptr)) : String(0);
  body += ",\"w\":32,\"h\":24,\"rssi\":"; body += WiFi.RSSI();
  body += ",\"fw\":\"" FW_VERSION "\",\"temps\":[";
  for (int i = 0; i < 768; i++) { if (i) body += ','; body += String(acc[i], 1); }
  body += "]}";

  WiFiClientSecure client;
#ifdef API_ROOT_CA
  client.setCACert(API_ROOT_CA);          // recommended: paste the root CA of your Vercel domain in secrets.h
#else
  client.setInsecure();                   // works everywhere, but does not verify the server certificate
#endif
  HTTPClient http;
  http.setTimeout(20000);
  if (!http.begin(client, API_URL)) { Serial.println("http.begin failed"); return false; }
  http.addHeader("content-type", "application/json");
  http.addHeader("x-device-key", DEVICE_KEY);
  int code = http.POST(body);
  String resp = http.getString();
  http.end();
  Serial.printf("POST %d (%u bytes): %s\n", code, body.length(), resp.substring(0, 160).c_str());
  return code == 200;
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Wire.begin(21, 22);
  Wire.setClock(400000);                  // MLX90640 supports 1 MHz; 400 kHz is safe with long wires
  if (!mlx.begin(MLX90640_I2CADDR_DEFAULT, &Wire)) {
    Serial.println("MLX90640 not found - check wiring");
    while (true) delay(1000);
  }
  mlx.setMode(MLX90640_CHESS);
  mlx.setResolution(MLX90640_ADC_18BIT);
  mlx.setRefreshRate(MLX90640_2_HZ);
  wifiConnect();
  configTime(0, 0, "pool.ntp.org", "time.google.com");
}

void loop() {
  const unsigned long period = (unsigned long)CAPTURE_MIN * 60000UL;
  if (firstShot || millis() - lastShot >= period) {
    int h = localHour();
    bool daytime = !timeValid() || (h >= DAY_START_H && h < DAY_END_H);
    if (daytime || firstShot) {
      wifiConnect();
      if (captureAverage()) {
        for (int attempt = 0; attempt < 3 && !postFrame(); attempt++) delay(5000);
      } else {
        Serial.println("capture failed");
      }
    }
    lastShot = millis();
    firstShot = false;
  }
  delay(1000);
}
