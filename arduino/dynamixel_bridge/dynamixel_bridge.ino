const uint8_t DIR_PIN = 2;
#define BUS Serial2

uint32_t busBaud = 1000000;

void setup() {
  Serial.begin(115200);
  BUS.begin(busBaud);
  pinMode(DIR_PIN, OUTPUT);
  digitalWrite(DIR_PIN, LOW);  
}

int hexVal(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

void sendPacket(const uint8_t *buf, size_t n) {
  while (BUS.available()) BUS.read();
  digitalWrite(DIR_PIN, HIGH);
  BUS.write(buf, n);
  BUS.flush();        
  while (BUS.available()) BUS.read(); 
  digitalWrite(DIR_PIN, LOW);

  uint8_t rx[64];
  size_t k = 0;
  unsigned long t0 = millis();
  unsigned long last = micros();
  while (millis() - t0 < 20) {
    if (BUS.available()) {
      if (k < sizeof(rx)) rx[k++] = BUS.read();
      last = micros();
      t0 = millis() - 10;     
    } else if (k > 0 && micros() - last > 2000) {
      break;
    }
  }
  Serial.print("RSP ");
  for (size_t i = 0; i < k; i++) {
    if (rx[i] < 16) Serial.print('0');
    Serial.print(rx[i], HEX);
  }
  Serial.println();
}

void handleLine(String s) {
  s.trim();
  if (s == "?") { Serial.println("DXL_BRIDGE"); return; }
  if (s.startsWith("BAUD ")) {
    busBaud = s.substring(5).toInt();
    BUS.end();
    BUS.begin(busBaud);
    Serial.println("OK");
    return;
  }
  if (s.startsWith("PKT ")) {
    uint8_t buf[64];
    size_t n = 0;
    int hi = -1;
    for (size_t i = 4; i < s.length() && n < sizeof(buf); i++) {
      int v = hexVal(s[i]);
      if (v < 0) continue;
      if (hi < 0) hi = v;
      else { buf[n++] = (hi << 4) | v; hi = -1; }
    }
    if (n) sendPacket(buf, n);
  }
}

void loop() {
  static String line;
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n') { handleLine(line); line = ""; }
    else if (c != '\r') line += c;
  }
}
