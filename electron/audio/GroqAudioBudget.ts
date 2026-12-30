// Keep one request per minute available for the startup connection check.
export class GroqAudioBudget {
    private requests: number[] = [];
    private blockedUntil = 0;

    reserve(now = Date.now()): number {
        this.requests = this.requests.filter(time => time > now - 60000);
        let available = this.blockedUntil;
        if (this.requests.length >= 19) available = Math.max(available, this.requests[0] + 60000);
        if (available > now) return available - now;
        this.requests.push(now);
        return 0;
    }

    pause(milliseconds: number) {
        this.blockedUntil = Math.max(this.blockedUntil, Date.now() + milliseconds);
    }
}
