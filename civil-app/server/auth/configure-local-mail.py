"""Configure only a fresh isolated CI Supabase stack; never a linked project."""
import os
import pathlib
import re
import shutil
import sys
import tomllib

def configure(root):
    assert os.environ.get("GITHUB_ACTIONS") == "true"
    root = pathlib.Path(root).resolve(strict=True)
    runner = pathlib.Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    assert root.parent == runner and root.name.startswith("civil-local-")
    config = root / "supabase" / "config.toml"
    assert config.is_file() and not config.is_symlink()
    assert not (root / "supabase" / ".temp" / "project-ref").exists()
    old = config.read_text()
    original = tomllib.loads(old)
    assert "auth" in original and "email" in original["auth"]
    def set_key(section, key, value, text):
        pattern = r"(?ms)(^\[" + re.escape(section) + r"\]\s*\n)(.*?)(?=^\[|\Z)"
        matches = list(re.finditer(pattern, text))
        assert len(matches) == 1, "Missing or duplicate config section"
        m = matches[0]
        body = m.group(2)
        expr = r"(?m)^" + re.escape(key) + r"\s*=.*$"
        new, count = re.subn(expr, lambda _: key+" = "+value, body)
        if not count:
            new = key+" = "+value+"\n"+body
        assert count <= 1
        return text[:m.start(2)]+new+text[m.end(2):]
    text = old
    for section, key, value in [
        ("auth","site_url",'"http://127.0.0.1:4175/"'),
        ("auth","additional_redirect_urls",'["http://127.0.0.1:4175/"]'),
        ("auth.email","enable_confirmations","true"),
        ("auth.email","max_frequency",'"1s"'),
    ]:
        text = set_key(section,key,value,text)
    templates = pathlib.Path(__file__).resolve().parent / "templates"
    target = root / "supabase" / "templates"
    target.mkdir(exist_ok=True)
    for kind, subject in [("confirmation","CIVIL email confirmation"),("recovery","CIVIL password recovery")]:
        assert not re.search(r"(?m)^\[auth\.email\.template\."+kind+r"\]",text)
        shutil.copyfile(templates / (kind+".html"),target / (kind+".html"))
        text += '\n[auth.email.template.'+kind+']\nsubject = "'+subject+'"\ncontent_path = "./supabase/templates/'+kind+'.html"\n'
    parsed=tomllib.loads(text)
    assert parsed["auth"]["email"]["enable_confirmations"] is True
    assert parsed["auth"]["site_url"] == "http://127.0.0.1:4175/"
    assert parsed["auth"]["email"]["template"]["confirmation"]["content_path"].endswith("confirmation.html")
    # Do not permit a configured external SMTP sender on a CI stack.
    assert not parsed["auth"]["email"].get("smtp",{}).get("enabled",False)
    config.write_text(text)
    print("PASS CIVIL isolated Auth confirmation/recovery templates and local SMTP capture configuration")
if __name__=="__main__":
    configure(sys.argv[1])
