import definition from './kick75-via.json';

export const KICK75 = {
  name: definition.name,
  vendorId: Number(definition.vendorId),
  productId: Number(definition.productId),
  usagePage: 0xff60,
  usage: 0x61,
  matrix: definition.matrix,
  customKeycodeStart: 0x7e00,
} as const;

export const RGB_EFFECTS = [
  '全部关闭', '纯色', '上下渐变', '左右渐变', '呼吸', '波段饱和度', '波段亮度',
  '风车饱和度', '风车亮度', '螺旋饱和度', '螺旋亮度', '全循环', '左右循环',
  '上下循环', '移动彩虹人字形', '内外循环', '双向内外循环', '风车循环',
  '螺旋循环', '双信标', '彩虹信标', '彩虹风车', '雨滴', '软糖雨滴',
  '色相呼吸', '色相摆动', '色相波浪', '输入热力图', '数字雨', '简单响应',
  '响应', '宽响应', '多重宽响应', '十字响应', '多重十字响应', '枢纽响应',
  '多重枢纽响应', '飞溅', '多重飞溅', '纯色飞溅', '多重纯色飞溅', '游戏模式',
  '位置模式',
] as const;

export const LAYER_NAMES = ['Mac 基本', 'Mac Fn', 'Windows 基本', 'Windows Fn', '侧灯 Fn', '层 5', '层 6', '层 7'];

export const LINK_MODES = ['2.4 GHz', '蓝牙 1', '蓝牙 2', '蓝牙 3', 'USB 有线'];
export const WIRELESS_STATES = ['空闲', '配对中', '连接中', '已连接', '已断开', '睡眠', '侦听'];

export const EXTENSION_CHANNEL = 0x00;
export const EXTENSION_STATUS_COMMAND = 0x15;
export const EXTENSION_STATUS_V1_COMMAND = 0x10;
export const EXTENSION_AGENT_COMMAND = 0x16;
export const EXTENSION_CAPS_LIGHT_COMMAND = 0x17;

export const KICK75_WIRELESS = {
  dongleProductId: 0x3247,
  keyboardUsagePage: 1,
  keyboardUsage: 6,
} as const;
