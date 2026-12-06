// SmartHarvest 360 firmware v1.1.0 — standalone configuration build
#include <Arduino.h>
#include <DHT.h>
#include <HTTPClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <cJSON.h>
#include <esp_sntp.h>
#include <esp_system.h>
#include <esp_timer.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <mbedtls/base64.h>
#include <math.h>
#include <memory>
#include <string.h>
#include <time.h>

// ============================================================
// SMART HARVEST 360 — ALL-IN-ONE ESP32-S3 CONFIGURATION
// Edit the values in this section. No config.local.h required.
// ============================================================

// Wi-Fi: use a 2.4 GHz network supported by the ESP32-S3.
#define WIFI_SSID "YOUR_2.4GHz_WIFI_NAME"
#define WIFI_PASSWORD "YOUR_WIFI_PASSWORD"

// Supabase project: use the project URL and public anon/publishable key.
// Never put a service_role or secret key in firmware.
#define SUPABASE_URL "https://YOUR_PROJECT_REF.supabase.co"
#define SUPABASE_ANON_KEY "YOUR_SUPABASE_ANON_OR_PUBLISHABLE_KEY"

// Device identity: must match public.devices.device_id exactly.
#define DEVICE_ID "SH360-DEVICE-001"

// Replace with the unique 64-character lowercase hex device token.
// Store SHA-256(token) in public.devices.device_token_hash.
// Do not use the Supabase anon key or service_role key as this token.
#define DEVICE_TOKEN "REPLACE_WITH_64_CHARACTER_LOWERCASE_HEX_DEVICE_TOKEN"

// Optional storage_batches.id UUID for this device's assigned batch.
// Leave empty if the device is not assigned to a batch.
#define BATCH_ID ""

// ESP32-S3-DevKitC-1 pin assignments
#define AIR_SENSOR_PIN 4
#define OFFLINE_LED_PIN 5
#define CONNECTING_LED_PIN 6
#define CONNECTED_LED_PIN 7
#define PIEZO_PIN 8

// Enable serial commands: net-off and net-on
#define ENABLE_TEST_COMMANDS 1

// Paste the complete, trusted PEM CA certificate bundle generated
// by your provisioning process between the markers below.
// Do not use a made-up certificate or disable TLS verification.
constexpr char SUPABASE_CA_CERT[] = R"SH360_PEM(
PASTE_THE_COMPLETE_VERIFIED_CA_CERTIFICATE_BUNDLE_HERE
)SH360_PEM";

// ============================================================
// END OF USER CONFIGURATION
// ============================================================


namespace {

constexpr char kFirmwareVersion[] = "1.1.0";
constexpr uint32_t kSensorPeriodMs = 2500;
constexpr uint32_t kStatusPeriodMs = 1000;
constexpr uint32_t kConnectTimeoutMs = 15000;
constexpr uint32_t kInitialNetworkRetryMs = 1000;
constexpr uint32_t kMaxRetryMs = 60000;
constexpr uint32_t kHttpTimeoutMs = 5000;
constexpr uint32_t kTlsTimeoutSeconds = 8;
constexpr int64_t kUsPerSecond = 1000000;
constexpr int64_t kEarliestTrustedUtc = 1704067200;  // 2024-01-01 UTC.
constexpr size_t kQueueCapacity = 256;

enum class NetworkState : uint8_t { Offline, Connecting, Connected };
enum class SensorState : uint8_t { Pending, Ok, Stale, Error };

struct TimeAnchor {
    int64_t utcUs;
    int64_t monotonicUs;
};

struct SensorRecord {
    char id[37];
    int64_t capturedUs;
    int64_t capturedUtcUs;  // Zero if captured before SNTP; use the first anchor.
    float temperature;
    float humidity;
    NetworkState network;
    bool hasRssi;
    int32_t rssi;
};

struct SoundStep {
    uint16_t pitch;
    uint16_t durationMs;
};

constexpr SoundStep kSuccessSound[] = {{2600, 90}, {0, 85}, {2600, 90}};
constexpr SoundStep kFailureSound[] = {{520, 350}};

DHT airSensor(AIR_SENSOR_PIN, DHT22);
NetworkState networkState = NetworkState::Offline;
SensorState sensorState = SensorState::Pending;
bool haveReading = false;
float lastTemperature = 0.0f;
float lastHumidity = 0.0f;
uint32_t lastSensorMs = 0;
uint32_t lastStatusMs = 0;
uint32_t connectStartedMs = 0;
uint32_t retryStartedMs = 0;
uint32_t retryWaitMs = 0;
uint32_t nextNetworkRetryMs = kInitialNetworkRetryMs;
bool networkEnabled = true;
bool sntpStarted = false;

const SoundStep* sound = nullptr;
size_t soundLength = 0;
size_t soundIndex = 0;
uint32_t soundStepStartedMs = 0;

portMUX_TYPE sharedLock = portMUX_INITIALIZER_UNLOCKED;
SensorRecord records[kQueueCapacity];
size_t queueHead = 0;
size_t queueDepth = 0;
uint64_t queueDrops = 0;
bool workerOnline = false;
TimeAnchor firstAnchor{};
TimeAnchor latestAnchor{};
const char* cloudStatus = "disabled";
int cloudHttpCode = 0;

// Set before the worker is created, then read only by that worker.
String projectUrl;

using Json = std::unique_ptr<cJSON, decltype(&cJSON_Delete)>;
using JsonText = std::unique_ptr<char, decltype(&cJSON_free)>;

const char* networkName(NetworkState state) {
    switch (state) {
        case NetworkState::Connecting: return "connecting";
        case NetworkState::Connected: return "connected";
        default: return "offline";
    }
}

const char* sensorName(SensorState state) {
    switch (state) {
        case SensorState::Ok: return "ok";
        case SensorState::Stale: return "stale";
        case SensorState::Error: return "error";
        default: return "pending";
    }
}

void setNetworkState(NetworkState state) {
    networkState = state;
    portENTER_CRITICAL(&sharedLock);
    workerOnline = state == NetworkState::Connected;
    portEXIT_CRITICAL(&sharedLock);
}

void setCloudStatus(const char* status, int code = INT_MIN) {
    portENTER_CRITICAL(&sharedLock);
    cloudStatus = status;
    if (code != INT_MIN) {
        cloudHttpCode = code;
    }
    portEXIT_CRITICAL(&sharedLock);
}

void initializeHardware() {
    Serial.begin(115200);
    pinMode(OFFLINE_LED_PIN, OUTPUT);
    pinMode(CONNECTING_LED_PIN, OUTPUT);
    pinMode(CONNECTED_LED_PIN, OUTPUT);
    pinMode(PIEZO_PIN, OUTPUT);
    digitalWrite(OFFLINE_LED_PIN, HIGH);
    digitalWrite(CONNECTING_LED_PIN, LOW);
    digitalWrite(CONNECTED_LED_PIN, LOW);
    digitalWrite(PIEZO_PIN, LOW);

    WiFi.persistent(false);
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(false);
}

void initializeSensor() {
    airSensor.begin();
    pinMode(AIR_SENSOR_PIN, INPUT);  // The validated board has a 10 kΩ pull-up.
    lastSensorMs = millis();
}

void updateStatusLEDs(uint32_t now) {
    const bool red = networkState == NetworkState::Offline;
    const bool yellow = networkState == NetworkState::Connecting &&
                        ((now - connectStartedMs) / 250U) % 2U == 0;
    const bool green = networkState == NetworkState::Connected;
    // Clear inactive outputs before lighting the active one.
    if (!red) digitalWrite(OFFLINE_LED_PIN, LOW);
    if (!yellow) digitalWrite(CONNECTING_LED_PIN, LOW);
    if (!green) digitalWrite(CONNECTED_LED_PIN, LOW);
    if (red) digitalWrite(OFFLINE_LED_PIN, HIGH);
    if (yellow) digitalWrite(CONNECTING_LED_PIN, HIGH);
    if (green) digitalWrite(CONNECTED_LED_PIN, HIGH);
}

void startSoundStep(uint32_t now) {
    soundStepStartedMs = now;
    const uint16_t pitch = sound[soundIndex].pitch;
    if (pitch != 0) {
        tone(PIEZO_PIN, pitch);
    } else {
        noTone(PIEZO_PIN);
    }
}

void startSound(const SoundStep* steps, size_t count, uint32_t now) {
    if (sound != nullptr) {
        noTone(PIEZO_PIN);
    }
    sound = steps;
    soundLength = count;
    soundIndex = 0;
    startSoundStep(now);
}

void playSuccessSound(uint32_t now) {
    startSound(kSuccessSound, sizeof(kSuccessSound) / sizeof(kSuccessSound[0]), now);
}

void playFailureSound(uint32_t now) {
    startSound(kFailureSound, sizeof(kFailureSound) / sizeof(kFailureSound[0]), now);
}

void handleSound(uint32_t now) {
    if (sound == nullptr || now - soundStepStartedMs < sound[soundIndex].durationMs) {
        return;
    }
    if (++soundIndex == soundLength) {
        noTone(PIEZO_PIN);
        sound = nullptr;
    } else {
        startSoundStep(now);
    }
}

void onTimeSynchronized(struct timeval* timeValue) {
    const int64_t monotonicUs = esp_timer_get_time();
    if (timeValue == nullptr || timeValue->tv_sec < kEarliestTrustedUtc ||
        timeValue->tv_usec < 0 || timeValue->tv_usec >= kUsPerSecond) {
        return;
    }
    const TimeAnchor anchor{
        static_cast<int64_t>(timeValue->tv_sec) * kUsPerSecond + timeValue->tv_usec,
        monotonicUs
    };
    portENTER_CRITICAL(&sharedLock);
    if (firstAnchor.utcUs == 0) {
        firstAnchor = anchor;
    }
    latestAnchor = anchor;
    portEXIT_CRITICAL(&sharedLock);
}

void synchronizeTime() {
    if (sntpStarted || networkState != NetworkState::Connected) {
        return;
    }
    sntp_set_time_sync_notification_cb(onTimeSynchronized);
    configTime(0, 0, "pool.ntp.org", "time.google.com");
    sntpStarted = true;
}

void connectWiFi(uint32_t now) {
    connectStartedMs = now;
    setNetworkState(NetworkState::Connecting);
    // Always begin, even with the studio credentials or cloud disabled.
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

void handleWiFi(uint32_t now) {
    if (!networkEnabled) return;

    switch (networkState) {
        case NetworkState::Offline:
            if (now - retryStartedMs >= retryWaitMs) {
                connectWiFi(now);
            }
            break;
        case NetworkState::Connecting:
            if (WiFi.status() == WL_CONNECTED) {
                setNetworkState(NetworkState::Connected);
                nextNetworkRetryMs = kInitialNetworkRetryMs;
                playSuccessSound(now);
            } else if (now - connectStartedMs >= kConnectTimeoutMs) {
                setNetworkState(NetworkState::Offline);
                WiFi.disconnect(false, false);
                playFailureSound(now);
                retryStartedMs = now;
                retryWaitMs = nextNetworkRetryMs;
                nextNetworkRetryMs = min(nextNetworkRetryMs * 2U, kMaxRetryMs);
            }
            break;
        case NetworkState::Connected:
            if (WiFi.status() != WL_CONNECTED) {
                setNetworkState(NetworkState::Offline);
                WiFi.disconnect(false, false);
                retryStartedMs = now;
                retryWaitMs = kInitialNetworkRetryMs;
            }
            break;
    }
}

#if ENABLE_TEST_COMMANDS
void handleTestCommands(uint32_t now) {
    static char command[24];
    static size_t used = 0;
    static bool tooLong = false;
    for (unsigned i = 0; i < 64 && Serial.available(); ++i) {
        const int ch = Serial.read();
        if (ch == '\r' || ch == '\n') {
            command[used] = '\0';
            if (!tooLong && strcmp(command, "net-off") == 0) {
                networkEnabled = false;
                setNetworkState(NetworkState::Offline);
                WiFi.disconnect(false, false);
                Serial.println("{\"event\":\"net-off\"}");
            } else if (!tooLong && strcmp(command, "net-on") == 0) {
                if (!networkEnabled) {
                    networkEnabled = true;
                    retryStartedMs = now;
                    retryWaitMs = 0;
                    nextNetworkRetryMs = kInitialNetworkRetryMs;
                }
                Serial.println("{\"event\":\"net-on\"}");
            }
            used = 0;
            tooLong = false;
        } else if (used < sizeof(command) - 1) {
            command[used++] = static_cast<char>(ch);
        } else {
            tooLong = true;
        }
    }
}
#endif

void makeRecordId(char (&id)[37]) {
    uint8_t bytes[16];
    esp_fill_random(bytes, sizeof(bytes));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    constexpr char hex[] = "0123456789abcdef";
    size_t offset = 0;
    for (size_t i = 0; i < sizeof(bytes); ++i) {
        if (i == 4 || i == 6 || i == 8 || i == 10) id[offset++] = '-';
        id[offset++] = hex[bytes[i] >> 4];
        id[offset++] = hex[bytes[i] & 0x0f];
    }
    id[offset] = '\0';
}

void createSensorRecord(float temperature, float humidity, int64_t capturedUs,
                        int64_t capturedUtcUs, NetworkState network, int32_t rssi) {
    SensorRecord record{};
    makeRecordId(record.id);
    record.capturedUs = capturedUs;
    record.capturedUtcUs = capturedUtcUs;
    record.temperature = temperature;
    record.humidity = humidity;
    record.network = network;
    record.hasRssi = network == NetworkState::Connected && rssi >= -127 && rssi < 0;
    record.rssi = rssi;

    portENTER_CRITICAL(&sharedLock);
    if (queueDepth == kQueueCapacity) {
        ++queueDrops;
    } else {
        records[(queueHead + queueDepth) % kQueueCapacity] = record;
        ++queueDepth;
    }
    portEXIT_CRITICAL(&sharedLock);
}

void readSensor(uint32_t now) {
    if (now - lastSensorMs < kSensorPeriodMs) return;
    lastSensorMs = now;  // No catch-up reads after a delayed loop.

    const int64_t capturedUs = esp_timer_get_time();
    portENTER_CRITICAL(&sharedLock);
    const TimeAnchor anchor = latestAnchor;
    portEXIT_CRITICAL(&sharedLock);
    const int64_t capturedUtcUs = anchor.utcUs != 0
        ? anchor.utcUs + (capturedUs - anchor.monotonicUs) : 0;
    const NetworkState capturedNetwork = networkState;
    const int32_t capturedRssi =
        capturedNetwork == NetworkState::Connected ? WiFi.RSSI() : 0;

    const float temperature = airSensor.readTemperature();
    const float humidity = airSensor.readHumidity();  // Same cached DHT frame.
    pinMode(AIR_SENSOR_PIN, INPUT);
    if (!isfinite(temperature) || temperature < -40.0f || temperature > 80.0f ||
        !isfinite(humidity) || humidity < 0.0f || humidity > 100.0f) {
        sensorState = haveReading ? SensorState::Stale : SensorState::Error;
        return;
    }

    lastTemperature = temperature;
    lastHumidity = humidity;
    haveReading = true;
    sensorState = SensorState::Ok;
    createSensorRecord(temperature, humidity, capturedUs, capturedUtcUs,
                       capturedNetwork, capturedRssi);
}

bool isLowerHex(char ch) {
    return (ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f');
}

bool isUuid(const char* text) {
    if (strlen(text) != 36) return false;
    for (size_t i = 0; i < 36; ++i) {
        const char ch = text[i];
        if (i == 8 || i == 13 || i == 18 || i == 23) {
            if (ch != '-') return false;
        } else if (!isLowerHex(ch) && !(ch >= 'A' && ch <= 'F')) {
            return false;
        }
    }
    return true;
}

bool hasValidDeviceId() {
    constexpr char id[] = DEVICE_ID;
    constexpr size_t length = sizeof(id) - 1;
    // Require the exact registered text; do not silently trim it.
    if (length == 0 || length > 128 || id[0] == ' ' || id[length - 1] == ' ') {
        return false;
    }
    for (size_t i = 0; i < length; ++i) {
        const auto byte = static_cast<unsigned char>(id[i]);
        if (byte < 0x20 || byte == 0x7f) return false;
        // UTF-8 encodes the C1 controls U+0080–U+009F as C2 80–9F.
        if (byte == 0xc2 && i + 1 < length) {
            const auto next = static_cast<unsigned char>(id[i + 1]);
            if (next >= 0x80 && next <= 0x9f) return false;
        }
    }
    return true;
}

bool hasValidDeviceToken() {
    const char* token = DEVICE_TOKEN;
    if (strlen(token) != 64) return false;
    for (; *token; ++token) {
        if (!isLowerHex(*token)) return false;
    }
    return true;
}

bool hasAllowedApiKey() {
    const String key(SUPABASE_ANON_KEY);
    if (key.length() == 0 || key.length() > 4096) return false;
    for (size_t i = 0; i < key.length(); ++i) {
        const char ch = key[i];
        if (!((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') ||
              (ch >= '0' && ch <= '9') || ch == '-' || ch == '_' || ch == '.')) {
            return false;
        }
    }
    if (key.startsWith("sb_publishable_")) return key.length() > 15;

    // For legacy JWT API keys, reject any role other than anon before sending.
    // This is a configuration guard, not signature verification.
    const int firstDot = key.indexOf('.');
    const int secondDot = firstDot >= 0 ? key.indexOf('.', firstDot + 1) : -1;
    if (firstDot <= 0 || secondDot <= firstDot + 1 ||
        static_cast<size_t>(secondDot + 1) >= key.length() ||
        key.indexOf('.', secondDot + 1) >= 0) {
        return false;
    }
    String encoded = key.substring(firstDot + 1, secondDot);
    if (encoded.length() % 4 == 1) return false;
    encoded.replace('-', '+');
    encoded.replace('_', '/');
    while (encoded.length() % 4 != 0) encoded += '=';
    unsigned char decoded[768];
    size_t length = 0;
    if (mbedtls_base64_decode(decoded, sizeof(decoded) - 1, &length,
                              reinterpret_cast<const unsigned char*>(encoded.c_str()),
                              encoded.length()) != 0) {
        return false;
    }
    decoded[length] = '\0';
    const Json claims(cJSON_Parse(reinterpret_cast<const char*>(decoded)), cJSON_Delete);
    const cJSON* role = cJSON_GetObjectItemCaseSensitive(claims.get(), "role");
    return cJSON_IsString(role) && strcmp(role->valuestring, "anon") == 0;
}

bool configureCloud() {
    projectUrl = SUPABASE_URL;
    while (projectUrl.endsWith("/")) projectUrl.remove(projectUrl.length() - 1);
    if (!projectUrl.startsWith("https://") || projectUrl.length() <= 8) return false;
    for (size_t i = 8; i < projectUrl.length(); ++i) {
        const char ch = projectUrl[i];
        if (!((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') ||
              (ch >= '0' && ch <= '9') || ch == '-' || ch == '.' || ch == ':')) {
            return false;
        }
    }
    return strstr(SUPABASE_CA_CERT, "-----BEGIN CERTIFICATE-----") != nullptr &&
           strstr(SUPABASE_CA_CERT, "-----END CERTIFICATE-----") != nullptr &&
           hasValidDeviceId() && hasValidDeviceToken() &&
           (BATCH_ID[0] == '\0' || isUuid(BATCH_ID)) && hasAllowedApiKey();
}

bool beginCloudRequest(WiFiClientSecure& tls, HTTPClient& http, const String& url) {
    tls.setCACert(SUPABASE_CA_CERT);
    tls.setHandshakeTimeout(kTlsTimeoutSeconds);
    http.setConnectTimeout(kHttpTimeoutMs);
    http.setTimeout(kHttpTimeoutMs);
    http.setReuse(false);
    http.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
    if (!http.begin(tls, url)) return false;
    http.addHeader("apikey", SUPABASE_ANON_KEY);
    http.addHeader("x-device-token", DEVICE_TOKEN);
    http.addHeader("Content-Type", "application/json");
    return true;
}

bool formatSampleTime(const SensorRecord& record, const TimeAnchor& anchor,
                      char (&timestamp)[32]) {
    // Only the first anchor is used for pre-sync records. Later SNTP corrections
    // affect new samples, not queued records or the result of a retry.
    const int64_t utcUs = record.capturedUtcUs != 0
        ? record.capturedUtcUs : anchor.utcUs + (record.capturedUs - anchor.monotonicUs);
    if (utcUs <= 0) return false;
    const time_t seconds = static_cast<time_t>(utcUs / kUsPerSecond);
    struct tm utc{};
    char wholeSeconds[24];
    if (gmtime_r(&seconds, &utc) == nullptr ||
        strftime(wholeSeconds, sizeof(wholeSeconds), "%Y-%m-%dT%H:%M:%S", &utc) == 0) {
        return false;
    }
    const int written = snprintf(timestamp, sizeof(timestamp), "%s.%06luZ", wholeSeconds,
                                 static_cast<unsigned long>(utcUs % kUsPerSecond));
    return written > 0 && static_cast<size_t>(written) < sizeof(timestamp);
}

bool uploadToSupabase(const SensorRecord& record, const TimeAnchor& anchor) {
    char timestamp[32];
    if (!formatSampleTime(record, anchor, timestamp)) {
        setCloudStatus("sample_time_error");
        return false;
    }

    const Json row(cJSON_CreateObject(), cJSON_Delete);
    if (!row ||
        !cJSON_AddStringToObject(row.get(), "device_id", DEVICE_ID) ||
        !cJSON_AddStringToObject(row.get(), "ingestion_id", record.id) ||
        !(BATCH_ID[0] ? cJSON_AddStringToObject(row.get(), "batch_id", BATCH_ID)
                      : cJSON_AddNullToObject(row.get(), "batch_id")) ||
        !cJSON_AddNumberToObject(row.get(), "air_temperature_c", record.temperature) ||
        !cJSON_AddNumberToObject(row.get(), "relative_humidity_percent", record.humidity) ||
        !(record.hasRssi ? cJSON_AddNumberToObject(row.get(), "wifi_rssi_dbm", record.rssi)
                         : cJSON_AddNullToObject(row.get(), "wifi_rssi_dbm")) ||
        !cJSON_AddStringToObject(row.get(), "sensor_status", "OK") ||
        !cJSON_AddStringToObject(row.get(), "device_status",
                                 record.network == NetworkState::Connected ? "ONLINE" : "OFFLINE") ||
        !cJSON_AddStringToObject(row.get(), "measured_at", timestamp)) {
        setCloudStatus("sample_payload_error");
        return false;
    }
    const JsonText body(cJSON_PrintUnformatted(row.get()), cJSON_free);
    if (!body) {
        setCloudStatus("sample_payload_error");
        return false;
    }

    WiFiClientSecure tls;
    HTTPClient http;
    if (!beginCloudRequest(tls, http, projectUrl + "/functions/v1/ingest-storage-reading")) {
        setCloudStatus("upload_https_setup_error", 0);
        return false;
    }
    setCloudStatus("uploading");
    const int code = http.POST(reinterpret_cast<uint8_t*>(body.get()), strlen(body.get()));
    http.end();

    // Report only the outcome and numeric code via the periodic status line.
    const bool acknowledged = code == 204;
    setCloudStatus(acknowledged ? "uploaded" :
                   (code <= 0 ? "upload_transport_error" : "upload_failed"), code);
    return acknowledged;
}

void handleOfflineQueue(void*) {
    uint32_t retryWait = kInitialNetworkRetryMs;
    int64_t retryAtUs = 0;
    for (;;) {
        SensorRecord head{};
        portENTER_CRITICAL(&sharedLock);
        const bool online = workerOnline;
        const bool queued = queueDepth != 0;
        const TimeAnchor anchor = firstAnchor;
        if (queued && online && anchor.utcUs != 0) {
            head = records[queueHead];
        }
        portEXIT_CRITICAL(&sharedLock);

        if (!online) {
            setCloudStatus("waiting_wifi");
        } else if (anchor.utcUs == 0) {
            setCloudStatus("waiting_ntp");
        } else if (!queued) {
            setCloudStatus("idle");
        } else if (esp_timer_get_time() >= retryAtUs) {
            if (uploadToSupabase(head, anchor)) {
                // Only this worker removes records. The producer never
                // overwrites the head, even while HTTPS is in progress.
                portENTER_CRITICAL(&sharedLock);
                queueHead = (queueHead + 1) % kQueueCapacity;
                --queueDepth;
                portEXIT_CRITICAL(&sharedLock);
                retryWait = kInitialNetworkRetryMs;
                retryAtUs = 0;
                vTaskDelay(1);
                continue;
            }
            retryAtUs = esp_timer_get_time() + static_cast<int64_t>(retryWait) * 1000;
            retryWait = min(retryWait * 2U, kMaxRetryMs);
        }
        vTaskDelay(pdMS_TO_TICKS(50));
    }
}

void printSystemStatus(uint32_t now) {
    if (now - lastStatusMs < kStatusPeriodMs) return;
    lastStatusMs = now;

    portENTER_CRITICAL(&sharedLock);
    const size_t depth = queueDepth;
    const uint64_t drops = queueDrops;
    const bool synced = firstAnchor.utcUs != 0;
    const char* status = cloudStatus;
    const int code = cloudHttpCode;
    portEXIT_CRITICAL(&sharedLock);

    char airC[16] = "null";
    char airRh[16] = "null";
    char rssiText[16] = "null";
    char ipText[20] = "null";
    char httpText[16] = "null";
    if (haveReading) {
        snprintf(airC, sizeof(airC), "%.1f", lastTemperature);
        snprintf(airRh, sizeof(airRh), "%.1f", lastHumidity);
    }
    if (networkState == NetworkState::Connected) {
        const IPAddress ip = WiFi.localIP();
        snprintf(ipText, sizeof(ipText), "\"%u.%u.%u.%u\"",
                 static_cast<unsigned>(ip[0]), static_cast<unsigned>(ip[1]),
                 static_cast<unsigned>(ip[2]), static_cast<unsigned>(ip[3]));
        const int32_t rssi = WiFi.RSSI();
        if (rssi >= -127 && rssi < 0) {
            snprintf(rssiText, sizeof(rssiText), "%ld", static_cast<long>(rssi));
        }
    }
    if (code != 0) snprintf(httpText, sizeof(httpText), "%d", code);

    const Json deviceId(cJSON_CreateString(hasValidDeviceId() ? DEVICE_ID : ""), cJSON_Delete);
    const JsonText deviceIdText(deviceId ? cJSON_PrintUnformatted(deviceId.get()) : nullptr,
                                cJSON_free);

    // Negative values in last_http_code are HTTPClient transport errors.
    Serial.printf(
        "{\"event\":\"status\",\"fw\":\"%s\",\"device_id\":%s,"
        "\"air_c\":%s,\"air_rh_pct\":%s,\"sensor\":\"%s\",\"wifi\":\"%s\","
        "\"ip\":%s,\"rssi_dbm\":%s,\"ntp\":\"%s\",\"supabase\":\"%s\","
        "\"last_http_code\":%s,\"queue_depth\":%u,\"queue_drops\":%llu}\n",
        kFirmwareVersion, deviceIdText ? deviceIdText.get() : "\"\"",
        airC, airRh, sensorName(sensorState),
        networkName(networkState), ipText, rssiText,
        synced ? "synced" : (sntpStarted ? "syncing" : "waiting_wifi"),
        status, httpText, static_cast<unsigned>(depth),
        static_cast<unsigned long long>(drops));
}

}  // namespace

void setup() {
    initializeHardware();
    initializeSensor();
    if (!configureCloud()) {
        Serial.println(
            "{\"event\":\"cloud_disabled\",\"reason\":\"Set valid SUPABASE_URL (HTTPS origin), "
            "SUPABASE_ANON_KEY (publishable or anon), SUPABASE_CA_CERT (CA PEM), "
            "DEVICE_ID (exact public.devices.device_id text, 1-128 bytes, trimmed, "
            "no control characters), and DEVICE_TOKEN (64 lowercase hex) "
            "in src/config.local.h; BATCH_ID may be empty or a UUID\"}");
    } else {
        setCloudStatus("waiting_wifi");
        if (xTaskCreate(handleOfflineQueue, "cloud_upload", 24576, nullptr, 1, nullptr)
            != pdPASS) {
            setCloudStatus("worker_start_failed");
        }
    }
    connectWiFi(millis());
}

void loop() {
    const uint32_t now = millis();
#if ENABLE_TEST_COMMANDS
    handleTestCommands(now);
#endif
    handleWiFi(now);
    updateStatusLEDs(now);
    handleSound(now);
    synchronizeTime();
    readSensor(now);
    printSystemStatus(now);
    delay(1);
}
