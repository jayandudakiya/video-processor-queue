import { memo, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Mail, ShieldCheck } from 'lucide-react';
import type { VerifyOtpResponsePayload } from '../types/video';
import { getReadableErrorMessage, requestOtpApi, verifyOtpApi } from '../services/api';
import { Button } from './ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/Card';
import { Input } from './ui/Input';

interface EmailVerificationDialogProps {
  open: boolean;
  initialEmail?: string;
  onClose: () => void;
  onVerified: (payload: VerifyOtpResponsePayload) => void;
}

type VerificationStep = 'email' | 'otp';

export const EmailVerificationDialog = memo(function EmailVerificationDialog({
  open,
  initialEmail = '',
  onClose,
  onVerified
}: EmailVerificationDialogProps) {
  const [step, setStep] = useState<VerificationStep>('email');
  const [email, setEmail] = useState(initialEmail);
  const [maskedEmail, setMaskedEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const otpInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    setEmail(initialEmail);
    setOtp('');
    setMaskedEmail('');
    setLocalError(null);
    setStep('email');
  }, [initialEmail, open]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const timeoutId = window.setTimeout(() => {
      if (step === 'email') {
        emailInputRef.current?.focus();
      } else {
        otpInputRef.current?.focus();
      }
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSendingOtp && !isVerifyingOtp) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.clearTimeout(timeoutId);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSendingOtp, isVerifyingOtp, onClose, open, step]);

  const canDismiss = useMemo(() => !isSendingOtp && !isVerifyingOtp, [isSendingOtp, isVerifyingOtp]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  const handleOverlayClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!canDismiss || event.target !== event.currentTarget) {
      return;
    }

    onClose();
  };

  const handleSendOtp = async () => {
    setIsSendingOtp(true);
    setLocalError(null);

    try {
      const response = await requestOtpApi(email);
      setEmail(response.email);
      setMaskedEmail(response.maskedEmail);
      setStep('otp');
      setOtp('');
    } catch (error) {
      setLocalError(getReadableErrorMessage(error));
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    setIsVerifyingOtp(true);
    setLocalError(null);

    try {
      const response = await verifyOtpApi(email, otp);
      onVerified(response);
    } catch (error) {
      setLocalError(getReadableErrorMessage(error));
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/35 p-4 backdrop-blur-sm sm:items-center"
      onMouseDown={handleOverlayClick}
    >
      <Card
        role="dialog"
        aria-modal="true"
        aria-labelledby="email-verification-title"
        className="w-full max-w-lg border border-border/70 shadow-xl"
      >
        <CardHeader className="space-y-3">
          <div className="flex items-start gap-3">
            <div className="rounded-full bg-primary/10 p-2 text-primary">
              {step === 'email' ? <Mail className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
            </div>
            <div className="space-y-1">
              <CardTitle id="email-verification-title" className="text-lg">
                {step === 'email' ? 'Verify Notification Email' : 'Enter 4-Digit OTP'}
              </CardTitle>
              <CardDescription>
                {step === 'email'
                  ? 'Verify your email once to receive conversion start and final summary notifications.'
                  : `We sent a 4-digit OTP to ${maskedEmail || email}.`}
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {step === 'email' ? (
            <div className="space-y-3">
              <label className="space-y-2 text-sm font-medium text-foreground">
                <span>Email address</span>
                <Input
                  ref={emailInputRef}
                  type="email"
                  placeholder="name@example.com"
                  value={email}
                  disabled={isSendingOtp}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </label>

              <p className="text-xs text-muted-foreground">
                This verified email will be reused for future uploads until the verification expires.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="space-y-2 text-sm font-medium text-foreground">
                <span>4-digit OTP</span>
                <Input
                  ref={otpInputRef}
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="1234"
                  value={otp}
                  disabled={isVerifyingOtp}
                  onChange={(event) => {
                    const numericValue = event.target.value.replace(/\D/g, '').slice(0, 4);
                    setOtp(numericValue);
                  }}
                />
              </label>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-muted-foreground">Need a new code?</p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={isSendingOtp || isVerifyingOtp}
                    onClick={() => {
                      setStep('email');
                      setOtp('');
                      setLocalError(null);
                    }}
                  >
                    Change Email
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isSendingOtp || isVerifyingOtp}
                    onClick={() => {
                      void handleSendOtp();
                    }}
                  >
                    {isSendingOtp ? 'Sending...' : 'Resend OTP'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {localError && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {localError}
            </div>
          )}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose} disabled={!canDismiss} className="w-full sm:w-auto">
              Cancel
            </Button>

            {step === 'email' ? (
              <Button
                type="button"
                onClick={() => {
                  void handleSendOtp();
                }}
                disabled={isSendingOtp}
                className="w-full sm:w-auto"
              >
                {isSendingOtp ? 'Sending OTP...' : 'Send OTP'}
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => {
                  void handleVerifyOtp();
                }}
                disabled={isVerifyingOtp || otp.length !== 4}
                className="w-full sm:w-auto"
              >
                {isVerifyingOtp ? 'Verifying...' : 'Verify Email'}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>,
    document.body
  );
});
