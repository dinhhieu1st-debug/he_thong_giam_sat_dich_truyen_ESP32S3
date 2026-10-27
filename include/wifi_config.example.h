#pragma once

// Copy this file to wifi_config.h. Do not commit the real password.
#define WIFI_SSID "YOUR_WIFI_NAME"
#define WIFI_PASSWORD "YOUR_WIFI_PASSWORD"

// Monitoring server receives newline-delimited JSON over TCP port 5000.
#define MONITORING_SERVER_HOST "192.168.137.227"
#define MONITORING_SERVER_PORT 5000

// Must match the monitoring point configured in the web interface.
#define BED_ID "BED-01"
#define ROOM_ID "Ward"
