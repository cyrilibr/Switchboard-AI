"""Server for the browser tests: the real application with a database that is thrown away."""
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, os.environ.get("SWITCHBOARD_ROOT", str(Path(__file__).parents[2])))  # another root tests another release
from switchboard.api import main  # noqa: E402

with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
    sys.argv = ["switchboard", "--port", os.environ.get("SWITCHBOARD_PORT", "8397"), "--db", str(Path(folder) / "e2e.db")]
    main.main()
