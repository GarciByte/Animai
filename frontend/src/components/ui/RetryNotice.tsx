
import { Button } from "@/components/ui/Button";

interface RetryNoticeProps {
    message: string;
    secondsLeft: number | null;
    onRetry: () => void;
}

export function RetryNotice({ message, secondsLeft, onRetry }: RetryNoticeProps) {
    return (
        <div role="status" className="flex flex-col items-center gap-2 py-4 text-center text-sm text-muted">
            <p>
                {secondsLeft !== null
                    ? `AniList está saturado. Reintentando en ${secondsLeft} s…`
                    : message}
            </p>
            <Button variant="secondary" size="sm" onClick={onRetry}>
                Reintentar ahora
            </Button>
        </div>
    );
}
