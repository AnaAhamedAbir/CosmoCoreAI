import ast
import logging
from typing import List, Dict, Any
from app.schemas.strategy import VisualStrategyConfig, StrategyNode, StrategyEdge

logger = logging.getLogger(__name__)

# Existing AST parser functions for legacy file support
def parse_strategy_params(file_path: str) -> dict:
    """
    Safely extracts parameters from a Backtrader strategy file using AST.
    Returns a dictionary of params: {param_name: default_value}
    """
    try:
        with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
            tree = ast.parse(f.read(), filename=file_path)

        for node in tree.body:
            # Look for class definitions
            if isinstance(node, ast.ClassDef):
                # Check for 'params' assignment inside the class
                for item in node.body:
                    if isinstance(item, ast.Assign):
                        # check if targets contains 'params'
                        is_params = False
                        for target in item.targets:
                            if isinstance(target, ast.Name) and target.id == 'params':
                                is_params = True
                                break
                        
                        if is_params:
                            return _extract_params_from_node(item.value)
                            
        return {}

    except Exception as e:
        logger.error(f"Error parsing strategy params for {file_path}: {e}")
        return {}

def _extract_params_from_node(value_node) -> dict:
    """
    Helper to extract values from AST nodes (Dict, Tuple, Call).
    """
    params = {}

    # Case 1: params = (('period', 20), ('rsi_upper', 70), )
    if isinstance(value_node, ast.Tuple):
        for elt in value_node.elts:
            if isinstance(elt, ast.Tuple) and len(elt.elts) == 2:
                key_node = elt.elts[0]
                val_node = elt.elts[1]
                
                key = _get_literal_value(key_node)
                val = _get_literal_value(val_node)
                
                if key is not None:
                    params[key] = val

    # Case 2: params = dict(period=20, rsi_upper=70)
    elif isinstance(value_node, ast.Call) and isinstance(value_node.func, ast.Name) and value_node.func.id == 'dict':
        for keyword in value_node.keywords:
            key = keyword.arg
            val = _get_literal_value(keyword.value)
            if key is not None:
                 params[key] = val
                 
    # Case 3: params = {'period': 20, 'rsi_upper': 70}
    elif isinstance(value_node, ast.Dict):
        for k, v in zip(value_node.keys, value_node.values):
            key = _get_literal_value(k)
            val = _get_literal_value(v)
            if key is not None:
                params[key] = val

    return params

def _get_literal_value(node):
    """
    Safely extracts literal values from AST nodes.
    Supports: Constant (Python 3.8+), Num, Str, NameConstant, UnaryOp (for negative numbers)
    """
    if isinstance(node, ast.Constant):  # Python 3.8+ for Num, Str, Bytes, NameConstant
        return node.value
    
    # Handle negative numbers (e.g. -1)
    elif isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
        operand = _get_literal_value(node.operand)
        if isinstance(operand, (int, float)):
            return -operand

    # Fallbacks for older python versions if needed (though 3.8+ is standard now)
    elif isinstance(node, ast.Num):
        return node.n
    elif isinstance(node, ast.Str):
        return node.s
    elif isinstance(node, ast.NameConstant): # True, False, None
        return node.value
        
    return None

# --- NEW: Visual Strategy Compiler ---

class VisualStrategyCompiler:
    def __init__(self, config: VisualStrategyConfig):
        self.nodes = {node.id: node for node in config.nodes}
        self.edges = config.edges
        self.adj = {node.id: [] for node in config.nodes}
        for edge in self.edges:
            if edge.source in self.adj:
                self.adj[edge.source].append(edge.target)
        
        self.indicators = []
        self.logic_lines = []
        self.node_vars = {}   # node_id -> variable_name
        self.node_kinds = {}  # node_id -> canonical indicator kind
        self.indent = "        "  # 8 spaces

    def compile(self, class_name: str = "GeneratedStrategy") -> str:
        if not self.nodes:
            raise ValueError("Visual strategy must contain at least one node.")
        self._scan_indicators()
        self._build_logic()
        if not self.logic_lines:
            raise ValueError("Visual strategy must connect at least one Condition/Trigger node to an Action node.")
        return self._generate_code(class_name)

    @staticmethod
    def _merged_node_params(node: StrategyNode) -> Dict[str, Any]:
        """Merge flat node.data fields with nested node.data['params'] (params takes precedence)."""
        raw_data = node.data if isinstance(node.data, dict) else {}
        nested = raw_data.get('params') if isinstance(raw_data.get('params'), dict) else {}
        merged = {k: v for k, v in raw_data.items() if k != 'params'}
        merged.update(nested)
        return merged

    def _scan_indicators(self):
        """Finds all indicator/trigger nodes with indicator config and prepares them for __init__."""
        count = 0
        for node in self.nodes.values():
            label = str(node.data.get('label', '') or '')
            params = self._merged_node_params(node)
            ind_hint = str(params.get('indicator') or label).upper()
            is_ind_node = node.type.upper() in ('INDICATOR', 'TRIGGER') or any(
                k in ind_hint for k in ('RSI', 'MACD', 'SMA', 'EMA', 'BOLLINGER', 'BB', 'ATR', 'CCI', 'STOCH')
            )
            if not is_ind_node:
                continue

            var_name = f"self.ind_{count}"
            if 'RSI' in ind_hint:
                period = max(1, min(int(float(params.get('period', 14))), 500))
                self.indicators.append(f"{var_name} = bt.indicators.RSI(self.data.close, period={period})")
                self.node_kinds[node.id] = 'RSI'
            elif 'MACD' in ind_hint:
                p1 = max(1, min(int(float(params.get('fast', 12))), 500))
                p2 = max(p1 + 1, min(int(float(params.get('slow', 26))), 500))
                ps = max(1, min(int(float(params.get('signal', 9))), 500))
                self.indicators.append(f"{var_name} = bt.indicators.MACD(self.data.close, period_me1={p1}, period_me2={p2}, period_signal={ps})")
                self.node_kinds[node.id] = 'MACD'
            elif 'EMA' in ind_hint:
                period = max(1, min(int(float(params.get('period', 20))), 500))
                self.indicators.append(f"{var_name} = bt.indicators.EMA(self.data.close, period={period})")
                self.node_kinds[node.id] = 'EMA'
            elif 'SMA' in ind_hint or 'MOV' in ind_hint:
                period = max(1, min(int(float(params.get('period', 20))), 500))
                self.indicators.append(f"{var_name} = bt.indicators.SMA(self.data.close, period={period})")
                self.node_kinds[node.id] = 'SMA'
            elif 'BOLLINGER' in ind_hint or ind_hint == 'BB':
                period = max(2, min(int(float(params.get('period', 20))), 500))
                dev = max(0.1, min(float(params.get('devfactor', params.get('std_dev', 2.0))), 10.0))
                self.indicators.append(f"{var_name} = bt.indicators.BollingerBands(self.data.close, period={period}, devfactor={dev})")
                self.node_kinds[node.id] = 'BB'
            elif 'ATR' in ind_hint:
                period = max(1, min(int(float(params.get('period', 14))), 500))
                self.indicators.append(f"{var_name} = bt.indicators.ATR(self.data, period={period})")
                self.node_kinds[node.id] = 'ATR'
            elif 'CCI' in ind_hint:
                period = max(1, min(int(float(params.get('period', 20))), 500))
                self.indicators.append(f"{var_name} = bt.indicators.CCI(self.data, period={period})")
                self.node_kinds[node.id] = 'CCI'
            elif 'STOCH' in ind_hint:
                period = max(1, min(int(float(params.get('period', 14))), 500))
                self.indicators.append(f"{var_name} = bt.indicators.Stochastic(self.data, period={period})")
                self.node_kinds[node.id] = 'STOCH'
            else:
                continue

            self.node_vars[node.id] = var_name
            count += 1

    def _build_logic(self):
        """Constructs the decision tree for the 'next' method from connected edges."""
        for edge in self.edges:
            source = self.nodes.get(edge.source)
            target = self.nodes.get(edge.target)
            if not source or not target:
                continue

            src_type = source.type.upper()
            tgt_type = target.type.upper()

            if src_type in ('CONDITION', 'TRIGGER') or 'CONDITION' in str(source.data.get('label', '')).upper():
                if tgt_type == 'ACTION' or 'ACTION' in str(target.data.get('label', '')).upper():
                    cond_code = self._parse_condition(source)
                    action_code = self._parse_action(target)
                    block = f"if {cond_code}:\n{self.indent}    {action_code}"
                    self.logic_lines.append(block)

    def _resolve_lhs(self, node: StrategyNode) -> tuple[str, str]:
        """Resolve LHS expression and indicator kind for a condition/trigger node."""
        if node.id in self.node_vars:
            var = self.node_vars[node.id]
            kind = self.node_kinds.get(node.id, '')
            if kind == 'MACD':
                return f"({var}.macd[0] - {var}.signal[0])", kind
            if kind == 'BB':
                return f"{var}.lines.mid[0]", kind
            if kind == 'STOCH':
                return f"{var}.percK[0]", kind
            return f"{var}[0]", kind

        incoming = [e for e in self.edges if e.target == node.id]
        for inc in incoming:
            if inc.source in self.node_vars:
                var = self.node_vars[inc.source]
                kind = self.node_kinds.get(inc.source, '')
                if kind == 'MACD':
                    return f"({var}.macd[0] - {var}.signal[0])", kind
                if kind == 'BB':
                    return f"{var}.lines.mid[0]", kind
                if kind == 'STOCH':
                    return f"{var}.percK[0]", kind
                return f"{var}[0]", kind

        # Match by indicator name in label if user did not link an indicator node explicitly
        label_up = str(node.data.get('label', '') or '').upper()
        for nid, kind in self.node_kinds.items():
            if kind in label_up:
                var = self.node_vars[nid]
                if kind == 'MACD':
                    return f"({var}.macd[0] - {var}.signal[0])", kind
                if kind == 'BB':
                    return f"{var}.lines.mid[0]", kind
                if kind == 'STOCH':
                    return f"{var}.percK[0]", kind
                return f"{var}[0]", kind

        return "self.data.close[0]", "PRICE"

    def _parse_condition(self, node: StrategyNode) -> str:
        import re

        params = self._merged_node_params(node)
        text = str(node.data.get('label', '') or '').strip()
        lhs, kind = self._resolve_lhs(node)
        prev_lhs = lhs.replace("[0]", "[-1]")

        op = str(params.get('operator', '') or '').strip().lower()
        val_raw = params.get('value', None)

        if op and val_raw is not None and str(val_raw).strip() != "":
            num = float(val_raw)
            if op in ('<', '>', '<=', '>=', '=='):
                if kind in ('SMA', 'EMA', 'BB'):
                    return f"self.data.close[0] {op} {lhs}"
                return f"{lhs} {op} {num}"
            if op == '=':
                return f"{lhs} == {num}"
            if op in ('crosses_above', 'crossing_up'):
                return f"({prev_lhs} <= {num} and {lhs} > {num})"
            if op in ('crosses_below', 'crossing_down'):
                return f"({prev_lhs} >= {num} and {lhs} < {num})"
            raise ValueError(f"Unsupported condition operator: '{op}'")

        # Fallback: parse explicit operator + number from label like "RSI(14) < 30" or "Close > SMA(20)"
        m = re.search(r"(<=|>=|<|>|==)\s*(-?\d+(?:\.\d+)?)", text)
        if m:
            parsed_op, parsed_num = m.group(1), float(m.group(2))
            return f"{lhs} {parsed_op} {parsed_num}"

        if kind in ('SMA', 'EMA', 'BB'):
            if '>' in text or 'above' in text.lower():
                return f"self.data.close[0] > {lhs}"
            if '<' in text or 'below' in text.lower():
                return f"self.data.close[0] < {lhs}"

        if kind == 'MACD':
            if '>' in text or 'bull' in text.lower() or 'above' in text.lower():
                return f"{lhs} > 0.0"
            if '<' in text or 'bear' in text.lower() or 'below' in text.lower():
                return f"{lhs} < 0.0"

        raise ValueError(
            f"Condition node '{text or node.id}' is missing a valid comparison operator and threshold."
        )

    def _parse_action(self, node: StrategyNode) -> str:
        params = self._merged_node_params(node)
        action_hint = str(params.get('action') or node.data.get('label', '') or '').lower()
        if "buy" in action_hint or "long" in action_hint:
            return "if not self.position: self.order = self.buy()"
        elif "close" in action_hint or "exit" in action_hint:
            return "if self.position: self.order = self.close()"
        elif "sell" in action_hint or "short" in action_hint:
            return "if self.position: self.order = self.close()"
        raise ValueError(f"Unsupported action node: '{node.data.get('label', node.id)}'")

    def _generate_code(self, class_name: str) -> str:
        from app.core.storage_isolation import sanitize_identifier
        safe_class_name = sanitize_identifier(class_name or "VisualStrategy")
        if not safe_class_name.isidentifier():
            safe_class_name = f"Strategy_{safe_class_name}"
        header = f"""import backtrader as bt
from app.strategies.base_strategy import BaseStrategy


class {safe_class_name}(BaseStrategy):
    # Auto-generated by Visual Strategy Compiler
    params = (
        ('stop_loss', 1.0),
        ('take_profit', 2.0),
    )

    def __init__(self):
        super().__init__()
"""
        ind_code = "".join(f"        {ind}\n" for ind in self.indicators) or "        pass\n"
        logic_header = """
    def next(self):
        if self.order:
            return
"""
        logic_code = "".join(f"        {line}\n" for line in self.logic_lines) or "        pass\n"
        return header + ind_code + logic_header + logic_code


def compile_visual_to_python(config_dict: Dict[str, Any], class_name: str = "VisualStrategy") -> str:
    config = VisualStrategyConfig(**config_dict)
    compiler = VisualStrategyCompiler(config)
    return compiler.compile(class_name)
