// คัดลอกไฟล์นี้เป็น secrets.h แล้วแก้ค่า (อย่าแชร์ secrets.h)
#pragma once
#define WIFI_SSID   "your-wifi"
#define WIFI_PASS   "your-wifi-password"
#define API_URL     "https://YOUR-PROJECT.vercel.app/api/thermal"
#define DEVICE_KEY  "same value as DEVICE_KEY on Vercel"
#define DEVICE_ID   "cam1"          // ต้องตรงกับ Settings › thermal.devices บนเว็บ

// (แนะนำ) ตรวจใบรับรองเซิร์ฟเวอร์: วาง root CA (PEM) ของโดเมน Vercel ที่นี่ แล้วเอา // ออก
// #define API_ROOT_CA "-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----\n"
