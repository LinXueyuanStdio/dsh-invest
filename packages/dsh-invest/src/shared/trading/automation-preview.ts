import type { AutomationContract, AutomationPlan, AutomationStart } from './automation.ts';

/** 核对时冻结切片和资金口径。反向合约的名义与保证金使用不同的币种。 */
export interface AutomationPreview {
  readonly accountId: string;
  readonly instrument: AutomationStart['instrument'];
  readonly contract?: AutomationContract;
  readonly plan: AutomationPlan;
  readonly budget: number;
  readonly notional: number;
  readonly reserved: number;
  readonly currency: string;
  readonly reserveCurrency: string;
  readonly unit: string;
  readonly step?: number;
  readonly priceStep?: number;
  readonly leverageMax?: number;
}
