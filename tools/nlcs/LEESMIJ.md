# Testbrug voor Captivate-stylesheets met msxsl:script

Om te controleren dat een eigen stylesheet (bijv. NLCS HeXML → DXF V9.1) op een *vereffende HeXML* hetzelfde doet als op het origineel, zonder Captivate of Dynamo:

```
pip install lxml
python3 tools/nlcs/xsltrun9.py STYLESHEET.xsl JOB.xml UIT.dxf     # XSLT via lxml, JScript-deel via node (brug9.js)
python3 tools/nlcs/cmpdxf.py ORIGINEEL.dxf VEREFFEND.dxf           # entiteiten tellen, coördinaatverschillen per groepscode
```

`xsltrun9.py` haalt de code uit `<msxsl:script>` en voert die in node uit als gewone JavaScript (ES3/JScript-compatibel). De stylesheet zelf staat niet in deze repository.
