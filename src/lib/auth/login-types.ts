export type LoginFlowResult = {
  error?: string;
  mfaRequired?: boolean;
  mfaSetupRequired?: boolean;
  username?: string;
  qrDataUrl?: string;
  secret?: string;
  otpauthUrl?: string;
  next?: string;
  ok?: boolean;
};
