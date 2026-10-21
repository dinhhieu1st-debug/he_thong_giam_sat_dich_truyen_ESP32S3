#pragma once
#include <Arduino.h>
class CommunicationService { public: void begin(); void update(); bool connected() const; private: void connect(); void command(const String&); void publish(); };
extern CommunicationService communication;

