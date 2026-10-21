#include "control_commands.h"
#include "system_state.h"
#include "sensor_manager.h"
#include "alert_engine.h"
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>

namespace { QueueHandle_t queueHandle=nullptr; }
ControlCommands controlCommands;

bool ControlCommands::begin(){queueHandle=xQueueCreate(12,sizeof(ControlCommand));return queueHandle!=nullptr;}
bool ControlCommands::enqueue(ControlCommandType type,int32_t value){
  if(!queueHandle)return false;ControlCommand c{type,value};return xQueueSend(queueHandle,&c,0)==pdTRUE;
}
void ControlCommands::process(){
  if(!queueHandle)return;ControlCommand c;
  while(xQueueReceive(queueHandle,&c,0)==pdTRUE){
    switch(c.type){
      case ControlCommandType::SetTargetDrops:{bool changed=c.value!=state.targetDropsPerMinute,starting=!state.monitoring;state.targetDropsPerMinute=c.value;state.monitoring=true;if(changed||starting)alertEngine.resetTraining();break;}
      case ControlCommandType::SetTargetFlow:state.targetFlowMlH=c.value;break;
      case ControlCommandType::SetMonitoring:{bool next=c.value!=0;if(next!=state.monitoring){state.monitoring=next;alertEngine.resetTraining();}break;}
      case ControlCommandType::SetAiDripLevel:state.aiDripLevel=c.value;break;
      case ControlCommandType::ResetTare:sensors.tare();break;
      case ControlCommandType::RecalibrateBaseline:alertEngine.recalibrateBaseline();break;
      case ControlCommandType::SetVitalsTestMode:state.vitalsTestMode=c.value;break;
    }
  }
}
