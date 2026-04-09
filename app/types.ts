// app/types.ts

export type DebtType = 
  | 'Credit Card' 
  | 'Personal Loan' 
  | 'Student Loan' 
  | 'Medical Bill' 
  | 'Auto Loan' 
  | 'Mortgage' 
  | 'Other';

export type Debt = {
  id: string;
  name: string;
  balance: number;
  minPayment: number;
  apr: number;
  type: DebtType;
  disabled?: boolean;
  paymentToSnowball?: boolean;
};

export type SimulationNode = {
  id: string;
  parentId: string | null;
  debtPaid: string;
  monthsTaken: number;
  totalMonthsElapsed: number;
  currentSnowball: number;
  remainingDebts: Debt[];
  extraDebtsPayedOff?: { name: string; minPayment: number }[];
  // Payment breakdown for the equation display
  debtMinPayment: number;       // the target debt's own min payment
  snowballBefore: number;       // the snowball amount BEFORE this debt was paid (i.e. the extra dumped on top)
};

export type Strategy = 'QUICKEST' | 'SAFEST' | 'HEAVY_HITTER';

export type SafestSubStrategy = 'SMALLEST_FIRST' | 'HIGHEST_APR_FIRST' | 'MOST_COSTLY_FIRST';

export type PriorityType = 'NONE' | 'CREDIT_CARD' | 'HIGH_APR' | 'PERSONAL_LOAN' | 'STUDENT_LOAN' | 'MEDICAL_BILL';