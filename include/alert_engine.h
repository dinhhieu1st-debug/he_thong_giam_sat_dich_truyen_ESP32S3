#pragma once
class AlertEngine { public: void begin(); void update(); void resetTraining(); void recalibrateBaseline(); };
extern AlertEngine alertEngine;

