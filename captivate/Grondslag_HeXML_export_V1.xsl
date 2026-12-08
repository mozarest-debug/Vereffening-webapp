<?xml version="1.0" encoding="UTF-8"?>
<!--
  ============================================================================
  GRONDSLAG HeXML-EXPORT - V1
  ============================================================================
  WAT DOET DIT BESTAND?
    Maakt van een Leica Captivate-job een HeXML-bestand (.xml) met ALLEEN de
    grondslag: de grondslagpunten, de opstellingen en alle waarnemingen naar die
    punten (total station en GNSS). De revisie (detailpunten, lijnen, vlakken)
    blijft weg. Het bestand is een gewone Captivate-HeXML en wordt direct
    ingelezen door de Vereffening-webapp (en door andere software die HeXML leest).

  WAT TELT ALS GRONDSLAG? (een punt hoeft maar aan een van de regels te voldoen)
    1. Het is een opstelpunt (ook een vrije opstelling).
    2. Het is gebruikt als aansluitpunt van een opstelling
       (vrije opstelling/resectie, bekend achterwaarts punt, controle).
    3. De puntcode staat in "codes" (standaard de grondslagcodes van de codelijst).
    4. De puntnaam begint met een van de "prefixen" (standaard uit).
    5. Het is gemeten vanuit minstens "minOpstellingen" verschillende
       opstellingen (standaard uit; zet op 2 om dubbel gemeten punten mee te nemen).
    Een GNSS-referentiestation (RTK-basis) blijft altijd staan. Werkt met HeXML 2.1 (Captivate) en 2.2 (iCON).

    Van elk grondslagpunt komen ALLE metingen mee, ook de gewone metingen
    ("normal") vanuit de revisie-opstellingen. Metingen naar detailpunten vallen weg.

  INSTELLINGEN (xsl:param hieronder, pas aan met Kladblok)
    codes            puntcodes die grondslag zijn, gescheiden door spaties.
                     Standaard: 900 NAP, 906 opstelplaats, 907 grondslagpunt,
                     909 meetsticker, 910 meetspijker, 911 waterpaspunt.
                     Voeg bijv. 908 (meetpunt) toe als je die ook voor grondslag gebruikt.
    prefixen         begin van puntnamen die grondslag zijn, bijv. 'GS GP'. Leeg = uit.
    minOpstellingen  0 = uit. 2 = ook elk punt dat vanuit 2 of meer opstellingen
                     gemeten is.
    codelijst        ja = de codelijst van de job blijft in het bestand (nodig om het
                     weer in Captivate of Infinity te lezen), nee = weglaten (kleiner).

  GEBRUIK IN CAPTIVATE
    Zet dit bestand in de map \CONVERT op de SD-kaart of USB-stick en zet het over
    met Instellingen > Tools > Gebruikersobjecten overzetten (XSL-stylesheets).
    Exporteren: Jobs & Data > Data exporteren > export met stylesheet, kies
    "Grondslag HeXML V1". De bestandsnaam eindigt op .xml (bijv. IB25094_GRONDSLAG.xml).
    Geen JScript: werkt op Captivate voor Windows (CC180) en Linux (CS20).

  (c) 2026 Jan Kok / AW Groep. Bijbehorende webapp: github.com/mozarest-debug/Vereffening-webapp
  ============================================================================
-->
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:l="http://www.landxml.org/schema/LandXML-1.2" xmlns:h="http://xml.hexagon.com/schema/HeXML-2.1" xmlns:h2="http://xml.hexagon.com/schema/HeXML-2.2" exclude-result-prefixes="l h h2">
  <!-- **************************************************************************************** -->
  <!-- (c) 2026, Jan Kok / AW Groep -->
  <!-- /id          : {65D10051-9D20-4C48-9CFA-D7DF8C66AEAA} -->
  <!-- /version     : 1.0 -->
  <!-- /date        : 2026-12-08 -->
  <!-- /description : Grondslag HeXML V1: alleen grondslagpunten, opstellingen en hun waarnemingen (TPS en GNSS), zonder revisie. Voor de Vereffening-webapp. -->
  <!-- **************************************************************************************** -->
  <xsl:variable name="fileExt" select="'xml'"/>
  <xsl:variable name="fileDesc" select="'Grondslag HeXML V1 - alleen grondslag en waarnemingen, zonder revisie'"/>

  <xsl:output method="xml" encoding="UTF-8" indent="no"/>

  <xsl:param name="codes" select="'900 906 907 909 910 911'"/>
  <xsl:param name="prefixen" select="''"/>
  <xsl:param name="minOpstellingen" select="0"/>
  <xsl:param name="codelijst" select="'ja'"/>

  <xsl:variable name="codesP" select="concat(' ', normalize-space($codes), ' ')"/>
  <xsl:variable name="doelen" select="' resection backsight orientation check control traverse '"/>

  <!-- sleutels (basisnaam = deel voor de @, zoals Captivate meervoudige metingen noemt: 9718@272) -->
  <xsl:key name="cpo" match="l:CgPoint" use="substring-before(concat(@name,'@'),'@')"/>
  <xsl:key name="hpo" match="h:Point | h2:Point" use="substring-before(concat(@uniqueID,'@'),'@')"/>
  <xsl:key name="st" match="l:InstrumentSetup" use="@stationName"/>
  <xsl:key name="bs" match="l:BacksightPoint" use="substring-before(concat(@pntRef,'@'),'@')"/>
  <xsl:key name="obs" match="l:ObservationGroup/l:RawObservation" use="substring-before(concat(l:TargetPoint/@pntRef,'@'),'@')"/>
  <xsl:key name="obsSt" match="l:ObservationGroup/l:RawObservation" use="concat(@setupID,'|',substring-before(concat(l:TargetPoint/@pntRef,'@'),'@'))"/>
  <xsl:key name="ref" match="l:GPSSetup[starts-with(@id, 'RefStation')]/l:GPSPosition" use="@pntRef"/>

  <!-- ===================================================== is dit punt grondslag? -> '1' of '' -->
  <xsl:template name="isGS">
    <xsl:param name="n"/>
    <xsl:choose>
      <xsl:when test="$n = ''"/>
      <xsl:when test="key('st', $n)">1</xsl:when>
      <xsl:when test="key('bs', $n)">1</xsl:when>
      <xsl:when test="key('obs', $n)[contains($doelen, concat(' ', @purpose, ' '))]">1</xsl:when>
      <xsl:when test="key('cpo', $n)[@code and contains($codesP, concat(' ', @code, ' '))]">1</xsl:when>
      <xsl:when test="key('hpo', $n)/*[local-name() = 'PointCode'][@code and contains($codesP, concat(' ', @code, ' '))]">1</xsl:when>
      <xsl:when test="key('ref', $n)">1</xsl:when>
      <xsl:when test="key('hpo', $n)[@class = 'reference']">1</xsl:when>
      <xsl:when test="number($minOpstellingen) &gt; 0 and count(key('obs', $n)[generate-id() = generate-id(key('obsSt', concat(@setupID, '|', $n))[1])]) &gt;= number($minOpstellingen)">1</xsl:when>
      <xsl:otherwise>
        <xsl:call-template name="prefix">
          <xsl:with-param name="n" select="$n"/>
          <xsl:with-param name="lijst" select="normalize-space($prefixen)"/>
        </xsl:call-template>
      </xsl:otherwise>
    </xsl:choose>
  </xsl:template>

  <xsl:template name="prefix">
    <xsl:param name="n"/>
    <xsl:param name="lijst"/>
    <xsl:if test="$lijst != ''">
      <xsl:variable name="p" select="substring-before(concat($lijst, ' '), ' ')"/>
      <xsl:choose>
        <xsl:when test="starts-with($n, $p)">1</xsl:when>
        <xsl:otherwise>
          <xsl:call-template name="prefix">
            <xsl:with-param name="n" select="$n"/>
            <xsl:with-param name="lijst" select="substring-after($lijst, ' ')"/>
          </xsl:call-template>
        </xsl:otherwise>
      </xsl:choose>
    </xsl:if>
  </xsl:template>

  <!-- ===================================================== kopie van alles wat niet gefilterd wordt -->
  <xsl:template match="@*|node()">
    <xsl:copy><xsl:apply-templates select="@*|node()"/></xsl:copy>
  </xsl:template>

  <!-- herkenning voor de webapp + korte samenvatting -->
  <xsl:template match="/l:LandXML">
    <xsl:copy>
      <xsl:apply-templates select="@*"/>
      <xsl:comment> grondslag-export V1 (Grondslag_HeXML_export_V1.xsl) codes="<xsl:value-of select="normalize-space($codes)"/>" prefixen="<xsl:value-of select="normalize-space($prefixen)"/>" minOpstellingen="<xsl:value-of select="$minOpstellingen"/>" </xsl:comment>
      <xsl:apply-templates select="node()"/>
    </xsl:copy>
  </xsl:template>

  <!-- ===================================================== LandXML-deel -->
  <xsl:template match="l:CgPoint">
    <xsl:variable name="gs"><xsl:call-template name="isGS"><xsl:with-param name="n" select="substring-before(concat(@name,'@'),'@')"/></xsl:call-template></xsl:variable>
    <xsl:if test="$gs = '1'"><xsl:copy><xsl:apply-templates select="@*|node()"/></xsl:copy></xsl:if>
  </xsl:template>

  <xsl:template match="l:ObservationGroup/l:RawObservation">
    <xsl:variable name="gs"><xsl:call-template name="isGS"><xsl:with-param name="n" select="substring-before(concat(l:TargetPoint/@pntRef,'@'),'@')"/></xsl:call-template></xsl:variable>
    <xsl:if test="$gs = '1'"><xsl:copy><xsl:apply-templates select="@*|node()"/></xsl:copy></xsl:if>
  </xsl:template>

  <xsl:template match="l:GPSSetup">
    <xsl:variable name="gs"><xsl:call-template name="isGS"><xsl:with-param name="n" select="substring-before(concat(l:GPSPosition/@pntRef,'@'),'@')"/></xsl:call-template></xsl:variable>
    <xsl:if test="$gs = '1'"><xsl:copy><xsl:apply-templates select="@*|node()"/></xsl:copy></xsl:if>
  </xsl:template>

  <xsl:template match="l:GPSVector">
    <xsl:variable name="gs"><xsl:call-template name="isGS"><xsl:with-param name="n" select="substring-before(concat(l:TargetPoint/@pntRef,'@'),'@')"/></xsl:call-template></xsl:variable>
    <xsl:if test="$gs = '1'"><xsl:copy><xsl:apply-templates select="@*|node()"/></xsl:copy></xsl:if>
  </xsl:template>

  <!-- revisie-lijnwerk, vlakken, ontwerpen: weg -->
  <xsl:template match="l:PlanFeatures | l:Parcels | l:Alignments | l:Surfaces | l:PipeNetworks | l:Roadways"/>

  <!-- ===================================================== HeXML-deel -->
  <xsl:template match="h:Point | h2:Point">
    <xsl:variable name="gs"><xsl:call-template name="isGS"><xsl:with-param name="n" select="substring-before(concat(@uniqueID,'@'),'@')"/></xsl:call-template></xsl:variable>
    <xsl:if test="$gs = '1'"><xsl:copy><xsl:apply-templates select="@*|node()"/></xsl:copy></xsl:if>
  </xsl:template>

  <xsl:template match="h:InstrumentSetup/h:RawObservation | h2:InstrumentSetup/h2:RawObservation">
    <xsl:variable name="gs"><xsl:call-template name="isGS"><xsl:with-param name="n" select="substring-before(concat(@targetPntRef,'@'),'@')"/></xsl:call-template></xsl:variable>
    <xsl:if test="$gs = '1'"><xsl:copy><xsl:apply-templates select="@*|node()"/></xsl:copy></xsl:if>
  </xsl:template>

  <xsl:template match="h:GPSSetup[h:GPSPosition] | h2:GPSSetup[h2:GPSPosition]">
    <xsl:variable name="gs"><xsl:call-template name="isGS"><xsl:with-param name="n" select="substring-before(concat(*[local-name() = 'GPSPosition']/@targetPntRef,'@'),'@')"/></xsl:call-template></xsl:variable>
    <xsl:if test="$gs = '1'"><xsl:copy><xsl:apply-templates select="@*|node()"/></xsl:copy></xsl:if>
  </xsl:template>

  <xsl:template match="h:Parcel | h:PlanFeature | h:Linework | h:Line | h:Area | h2:Parcel | h2:PlanFeature | h2:Linework | h2:Line | h2:Area"/>

  <xsl:template match="h:Codelist | h2:Codelist">
    <xsl:if test="$codelijst != 'nee'"><xsl:copy><xsl:apply-templates select="@*|node()"/></xsl:copy></xsl:if>
  </xsl:template>
</xsl:stylesheet>
