#pragma once

// Copy this file to wifi_config.h. Do not commit the real password.
#define WIFI_SSID "YOUR_WIFI_NAME"
#define WIFI_PASSWORD "YOUR_WIFI_PASSWORD"

// HIS Server receives newline-delimited JSON over TCP port 5000.
#define HIS_SERVER_HOST "192.168.137.227"
#define HIS_SERVER_PORT 5000

// Must match the bed configured/assigned in the HIS web interface.
#define BED_ID "BED-01"
#define ROOM_ID "Ward"
