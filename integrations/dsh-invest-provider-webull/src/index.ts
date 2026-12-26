import { brokerPlugin } from 'dsh-invest-broker';
import { driver } from './driver.ts';

export const { name, inject, apply } = brokerPlugin(driver);
