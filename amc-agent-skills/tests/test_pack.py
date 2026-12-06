import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from router import select
from validate import validate
class PackTests(unittest.TestCase):
    def names(self,task,include=()): return {s['name'] for s in select(task,include)}
    def test_structure(self): self.assertEqual(validate(),[])
    def test_unknown(self): self.assertEqual(self.names('xyzzy'),{'amc-context'})
    def test_wildlife(self): self.assertTrue({'amc-context','amc-game-intelligence','amc-mathematics'} <= self.names('Fix wildlife collision'))
    def test_save(self): self.assertIn('amc-memory',self.names('Perbaiki save import'))
    def test_layout(self): self.assertIn('amc-input-layout',self.names('Resize touch control deck'))
    def test_polyglot(self): self.assertIn('amc-polyglot',self.names('Rust + WASM'))
    def test_feline(self): self.assertIn('amc-rendering',self.names('feline coat animation'))
    def test_explicit(self): self.assertIn('amc-verification',self.names('xyzzy',['amc-verification']))
    def test_invalid_include(self):
        with self.assertRaises(ValueError): select('xyzzy',['nonexistent'])
    def test_not_substring(self): self.assertNotIn('amc-game-intelligence',self.names('maintain'))
if __name__=='__main__': unittest.main()
