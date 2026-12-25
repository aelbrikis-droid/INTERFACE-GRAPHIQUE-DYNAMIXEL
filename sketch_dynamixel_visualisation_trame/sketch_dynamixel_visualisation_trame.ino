// ============================================================================
// CONFIGURATION MATÉRIELLE & PROTOCOLE DYNAMIXEL AX-12
// ============================================================================
const byte DIR_PIN        = 2;        // Direction Half-Duplex : HIGH = TX, LOW = RX
const long BAUD_PC        = 9600;     // Vitesse du moniteur série
const long BAUD_SERVO     = 1000000;  // Vitesse du bus AX-12 (1 Mbps par défaut)

// Constantes du protocole Dynamixel v1.0
const byte HEADER_BYTE    = 0xFF;
const byte INST_WRITE     = 0x03;     // Instruction d'écriture
const byte REG_GOAL_POS   = 0x1E;     // Registre Goal Position (30)
const int  POS_MIN        = 0;
const int  POS_MAX        = 1023;

// ============================================================================
// FONCTIONS UTILITAIRES
// ============================================================================

/**
 * Affiche le contenu d'une trame en hexadécimal sur le moniteur série.
 */
void afficherTrame(const byte* trame, size_t taille) {
  Serial.print("Trame : ");
  for (size_t i = 0; i < taille; i++) {
    if (trame[i] < 0x10) {
      Serial.print("0");
    }
    Serial.print(trame[i], HEX);
    Serial.print(" ");
  }
  Serial.println();
}

/**
 * Calcule le checksum Dynamixel (complément à 1 de la somme des octets utiles).
 */
byte calculerChecksum(const byte* trame, size_t debut, size_t fin) {
  byte somme = 0;
  for (size_t i = debut; i <= fin; i++) {
    somme += trame[i];
  }
  return ~somme;
}

// ============================================================================
// CONTRÔLE DU SERVOMOTEUR
// ============================================================================

/**
 * Envoie une consigne de position (0 à 1023) à un servomoteur AX-12.
 */
void deplacerServo(byte id, int position) {
  position = constrain(position, POS_MIN, POS_MAX);

  byte posLow  = lowByte(position);   // Équivalent propre à (position & 0xFF)
  byte posHigh = highByte(position);  // Équivalent propre à ((position >> 8) & 0xFF)

  // Construction de la trame (9 octets)
  byte paquet[9] = {
    HEADER_BYTE,
    HEADER_BYTE,
    id,
    0x05,          // Longueur : Instruction (1) + Paramètres (3) + Checksum (1)
    INST_WRITE,
    REG_GOAL_POS,
    posLow,
    posHigh,
    0x00           // Placeholder pour le checksum
  };
  paquet[8] = calculerChecksum(paquet, 2, 7);

  // Transmission Half-Duplex sur Serial2
  digitalWrite(DIR_PIN, HIGH);
  Serial2.write(paquet, sizeof(paquet));
  Serial2.flush();                    // Attend la fin complète de l'émission
  digitalWrite(DIR_PIN, LOW);

  // Retour d'information sur le moniteur série
  Serial.print("Servo ");
  Serial.print(id);
  Serial.print(" -> position ");
  Serial.println(position);
  afficherTrame(paquet, sizeof(paquet));
}

// ============================================================================
// PROGRAMME PRINCIPAL
// ============================================================================

void setup() {
  pinMode(DIR_PIN, OUTPUT);
  digitalWrite(DIR_PIN, LOW);

  Serial.begin(BAUD_PC);
  Serial2.begin(BAUD_SERVO);

  Serial.println("Pret. Format attendu : ID position (ex: 1 512)");
}

void loop() {
  if (Serial.available() > 0) {
    // Ignorer les espaces ou retours à la ligne résiduels
    if (isDigit(Serial.peek())) {
      int id  = Serial.parseInt();
      int pos = Serial.parseInt();

      deplacerServo((byte)id, pos);
    }
    
    // Vide le buffer série jusqu'à la fin de la ligne
    while (Serial.available() > 0) {
      Serial.read();
    }
  }
}