import numpy as np
import logging

logger = logging.getLogger(__name__)

class AdaptiveTrendFinder:
    CANDIDATE_PERIOD_LADDER = [20, 30, 40, 50, 65, 80, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2000]

    def __init__(self, lookback=200, threshold='Strong', dev_threshold=2.0, enable_volume_filter=False, volume_multiplier=1.5, mode='fixed'):
        """
        lookback: amount of candles to look back (max lookback in 'auto' mode)
        threshold: minimum confidence level required to allow trades
        dev_threshold: maximum allowed deviation
        enable_volume_filter: whether to require volume confirmation
        volume_multiplier: how much volume should spike vs average
        mode: 'auto' (multi-period adaptive search) or 'fixed' (single lookback)
        """
        self.lookback = max(2, min(2000, int(lookback or 200)))
        self.threshold = threshold or 'Strong'
        self.dev_threshold = float(dev_threshold) if dev_threshold is not None else 2.0
        self.enable_volume_filter = bool(enable_volume_filter)
        self.volume_multiplier = float(volume_multiplier) if volume_multiplier is not None else 1.5
        self.mode = 'auto' if str(mode).lower() == 'auto' else 'fixed'
        
        # Confidence mapping for numerical comparison
        self.confidence_levels = {
            'Extremely Weak': 0.0,
            'Very Weak': 0.2,
            'Weak': 0.3,
            'Mostly Weak': 0.4,
            'Somewhat Weak': 0.5,
            'Moderately Weak': 0.6,
            'Moderate': 0.7,
            'Moderately Strong': 0.8,
            'Mostly Strong': 0.9,
            'Strong': 0.92,
            'Very Strong': 0.94,
            'Exceptionally Strong': 0.96,
            'Ultra Strong': 0.98
        }
        
    def update_params(self, lookback=None, threshold=None, dev_threshold=None, enable_volume_filter=None, volume_multiplier=None, mode=None):
        """Live-update parameters without recreating the object."""
        if lookback is not None:
            self.lookback = max(2, min(2000, int(lookback)))
        if threshold is not None:
            self.threshold = threshold
        if dev_threshold is not None:
            self.dev_threshold = float(dev_threshold)
        if enable_volume_filter is not None:
            self.enable_volume_filter = bool(enable_volume_filter)
        if volume_multiplier is not None:
            self.volume_multiplier = float(volume_multiplier)
        if mode is not None:
            self.mode = 'auto' if str(mode).lower() == 'auto' else 'fixed'

    def _get_periods(self, max_period: int = None):
        cap = max_period if max_period is not None else self.lookback
        if self.mode == 'fixed' or cap <= 20:
            return [cap]
        candidates = [p for p in self.CANDIDATE_PERIOD_LADDER if p < cap]
        candidates.append(cap)
        return candidates
            
    def _get_confidence(self, pearson_r):
        p = abs(pearson_r)
        if p < 0.2: return 'Extremely Weak'
        if p < 0.3: return 'Very Weak'
        if p < 0.4: return 'Weak'
        if p < 0.5: return 'Mostly Weak'
        if p < 0.6: return 'Somewhat Weak'
        if p < 0.7: return 'Moderately Weak'
        if p < 0.8: return 'Moderate'
        if p < 0.9: return 'Moderately Strong'
        if p < 0.92: return 'Mostly Strong'
        if p < 0.94: return 'Strong'
        if p < 0.96: return 'Very Strong'
        if p < 0.98: return 'Exceptionally Strong'
        return 'Ultra Strong'

    def analyze_trend(self, close_prices: list):
        """
        Calculates the best-fitting logarithmic trend channel for the given close prices.
        close_prices should be ordered chronologically (oldest to newest).
        """
        if not close_prices or len(close_prices) < 20:
            return None

        # Filter out non-positive or non-finite prices before taking logarithms
        valid_prices = [float(p) for p in close_prices if p is not None and np.isfinite(p) and float(p) > 0]
        if len(valid_prices) < 20:
            return None

        safe_lookback = max(2, min(2000, int(self.lookback or 200)))
        effective_lookback = min(safe_lookback, len(valid_prices))
        periods = self._get_periods(effective_lookback)
        max_period = max(periods)

        # Optimize by slicing only the max data needed
        prices = valid_prices[-max_period:] if len(valid_prices) > max_period else valid_prices

        # Precompute log prices
        log_prices = np.log(prices)
        n_prices = len(log_prices)

        best_pearson_r = -1
        best_period = periods[0]
        detected_slope = 0
        actual_pearson = 0
        best_dev = 0.0

        for length in periods:
            if length < 2 or n_prices < length:
                continue

            # Take the last `length` elements
            slice_log = log_prices[-length:]

            # Pine Script x-axis logic goes backwards. i=1 is the newest candle.
            # So reversed_log element 0 is the newest candle.
            reversed_log = slice_log[::-1]
            x = np.arange(1, length + 1)

            sumX = np.sum(x)
            sumXX = np.sum(x * x)
            sumY = np.sum(reversed_log)
            sumYX = np.sum(x * reversed_log)

            denominator = (length * sumXX - sumX * sumX)
            if denominator == 0:
                continue

            slope = (length * sumYX - sumX * sumY) / denominator
            if abs(slope) < 1e-12:
                slope = 0.0
            average = sumY / length
            intercept = average - slope * sumX / length + slope

            period_1 = length - 1
            regres = intercept + slope * period_1 * 0.5

            sumSlp = intercept
            sumDxx = 0
            sumDyy = 0
            sumDyx = 0
            sumDev = 0

            for i in range(period_1 + 1):
                lSrc = reversed_log[i]
                dxt = lSrc - average
                dyt = sumSlp - regres

                lSrc = lSrc - sumSlp
                sumSlp += slope

                sumDxx += dxt * dxt
                sumDyy += dyt * dyt
                sumDyx += dxt * dyt
                sumDev += lSrc * lSrc

            divisor = sumDxx * sumDyy
            if divisor <= 1e-24:
                pearsonR = 0.0
            else:
                pearsonR = float(np.clip(sumDyx / np.sqrt(divisor), -1.0, 1.0))

            # Pick candidate with highest |pearsonR| (if tied within 1e-6, prefer longer statistical sample)
            if best_pearson_r == -1 or abs(pearsonR) > best_pearson_r + 1e-6 or (abs(abs(pearsonR) - best_pearson_r) <= 1e-6 and length > best_period):
                best_pearson_r = abs(pearsonR)
                actual_pearson = pearsonR
                best_period = length
                detected_slope = slope

                # Sample residual std_dev (N - 1) matching frontend chart indicator
                std_dev = np.sqrt(max(0.0, sumDev) / period_1) if period_1 > 0 else 0.0
                if std_dev > 1e-12:
                    current_dev = abs(reversed_log[0] - intercept) / std_dev
                else:
                    current_dev = 0.0
                best_dev = current_dev
                
        if best_pearson_r == -1:
            return None
            
        confidence = self._get_confidence(best_pearson_r)
        
        # In PineScript math context, if slope > 0, older bars had higher log prices
        # (because `x` increases backwards), which means the trend goes DOWN over time (bearish).
        trend_direction = 'bearish' if detected_slope > 0 else 'bullish' if detected_slope < 0 else 'neutral'
        
        return {
            'period': best_period,
            'pearson_r': actual_pearson,
            'abs_pearson_r': best_pearson_r,
            'slope': detected_slope,
            'confidence': confidence,
            'direction': trend_direction,
            'deviation': best_dev
        }
        
    def is_trend_acceptable(self, trend_result, trade_side):
        """
        Validates if the current trend is strong enough and aligns with the trade direction.
        
        Args:
            trend_result: Output from analyze_trend
            trade_side: 'buy' for LONG, 'sell' for SHORT
            
        Returns:
            tuple: (is_acceptable: bool, reason: str)
        """
        if not trend_result:
            return False, "Insufficient data or weak correlation"
            
        # Check Confidence Level
        req_level = self.confidence_levels.get(self.threshold, 0)
        curr_level = self.confidence_levels.get(trend_result['confidence'], 0)
        
        # Only check direction if the trend is at least Moderate
        if curr_level >= self.confidence_levels['Moderate']:
            target_direction = 'bullish' if trade_side == 'buy' else 'bearish'
            
            # Reject if there is a strong trend against our target direction
            if trend_result['direction'] != target_direction:
                # We are trying to buy in a bearish trend, or sell in a bullish trend.
                # If the trend against us is very strong, we reject the trade.
                if curr_level >= req_level:
                    return False, f"Rejected: Strong opposing {trend_result['direction']} trend ({trend_result['confidence']})"
                else:
                    return True, "Accepted (Weak opposing trend allowed)"
                    
            # Check Deviation Limit
            if trend_result.get('deviation', 0) > self.dev_threshold:
                return False, f"Rejected: Trend deviation too high ({trend_result['deviation']:.2f} > {self.dev_threshold})"
        
            # If the trend aligns with us, check if it meets the minimum threshold
            if curr_level >= req_level:
                return True, f"Accepted: Confirmed {trend_result['confidence']} {trend_result['direction']} trend"
            else:
                return False, f"Rejected: Trend too weak ({trend_result['confidence']} < {self.threshold})"
                
        else:
             # Very weak or chopping market, maybe we just allow sideways scalping if user sets threshold very low
             if req_level == 0:
                 return True, "Accepted: Choppy/Neutral market (Low Threshold)"
             return False, f"Rejected: No clear trend ({trend_result['confidence']})"

    def check_volume_confirmation(self, volumes: list):
        """
        Validates whether latest candle volume meets the configured multiplier
        above the preceding completed-bar average volume.
        """
        if not self.enable_volume_filter or not volumes:
            return True, ""

        clean_vols = [float(v) for v in volumes if v is not None and np.isfinite(v) and float(v) >= 0]
        if not clean_vols:
            return True, ""

        lookback = max(2, min(2000, int(self.lookback or 200)))
        mult = float(self.volume_multiplier) if self.volume_multiplier and self.volume_multiplier > 0 else 1.5
        current_vol = clean_vols[-1]
        baseline_vols = clean_vols[-lookback - 1:-1] if len(clean_vols) > 1 else clean_vols
        if not baseline_vols:
            return True, ""

        avg_vol = sum(baseline_vols) / len(baseline_vols)
        required_vol = avg_vol * mult
        if current_vol < required_vol:
            return False, f"Rejected: Volume too low ({current_vol:.2f} < {required_vol:.2f})"
        return True, f"Vol OK ({current_vol:.2f})"
