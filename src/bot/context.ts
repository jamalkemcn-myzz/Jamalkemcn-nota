import { Context } from 'grammy';
import { BotEnv } from '../config/env.js';
import { HistoryService } from '../services/history.js';
import { ReceiptService } from '../services/receipt.js';
import { StatisticsService } from '../services/statistics.js';

export interface BotAuthInfo {
  telegramUserId: string;
  isAdmin: boolean;
  isPrivateChat: boolean;
}

export interface BotServices {
  env: BotEnv;
  receiptService: ReceiptService;
  historyService: HistoryService;
  statisticsService: StatisticsService;
}

export type BotContext = Context & {
  auth: BotAuthInfo;
  services: BotServices;
};
