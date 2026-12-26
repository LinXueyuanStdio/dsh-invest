import { createWatch } from './watch.ts';
import { brokerPlugin } from 'dsh-invest-broker';
import { driver } from './driver.ts';
import { marketData } from './market.ts';
import { modifyPrice } from './modify.ts';

export const { name, inject, apply } = brokerPlugin({ ...driver, modifyPrice, createWatch }, marketData);
