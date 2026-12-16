import { CancelGuidePage } from "@/components/cancel-guide-layout";
import { appleBillGuide, chargedAfterCancellingGuide, freeTrialGuide, sepaRefundGuide, unknownChargeGuide } from "@/content/problem-guides";

export function ChargedAfterCancellingPage() {
  return <CancelGuidePage guide={chargedAfterCancellingGuide} />;
}

export function AppleBillChargePage() {
  return <CancelGuidePage guide={appleBillGuide} />;
}

export function FreeTrialChargedPage() {
  return <CancelGuidePage guide={freeTrialGuide} />;
}

export function UnknownSubscriptionChargePage() {
  return <CancelGuidePage guide={unknownChargeGuide} />;
}

export function SepaDirectDebitRefundPage() {
  return <CancelGuidePage guide={sepaRefundGuide} />;
}
