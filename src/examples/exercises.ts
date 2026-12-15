import { runTestbenchSimulation, TestbenchRunResult } from '../vhdl/testbench';
import { Diagnostic, VhdlFile } from '../vhdl/types';

export interface ExerciseTestCase {
  id: string;
  label: string;
  description: string;
}

export interface LabExercise {
  id: string;
  title: string;
  difficulty: 'Einstieg' | 'Mittel' | 'Fortgeschritten';
  topic: string;
  fileName: string;
  entityName: string;
  description: string;
  hints: string[];
  starterCode: string;
  solutionCode: string;
  testCases: ExerciseTestCase[];
  testbenchCode: string;
}

export interface ExerciseTestCaseResult {
  id: string;
  label: string;
  description: string;
  passed: boolean;
  message?: string;
}

export interface ExerciseCheckResult {
  exerciseId: string;
  passedCount: number;
  totalCount: number;
  allPassed: boolean;
  compileErrors: Diagnostic[];
  results: ExerciseTestCaseResult[];
  runResult: TestbenchRunResult;
}

/**
 * Generates a realistic contact-bounce bit sequence ending on `targetBit`.
 */
export function generateBounceSequence(targetBit: '0' | '1'): ('0' | '1')[] {
  return targetBit === '1' ? ['1', '0', '1', '0', '1'] : ['0', '1', '0', '1', '0'];
}

export const LAB_EXERCISES: LabExercise[] = [
  {
    id: 'ex-fulladder',
    title: 'Volladdierer (1-Bit)',
    difficulty: 'Einstieg',
    topic: 'Kombinatorische Logik',
    fileName: 'fulladder.vhd',
    entityName: 'fulladder',
    description:
      'Implementiere einen 1-Bit-Volladdierer mit den Eingängen a, b, cin sowie den Ausgängen sum (Summe) und cout (Übertrag). Alle 8 Eingangskombinationen werden automatisch geprüft.',
    hints: [
      'Die Summe ergibt sich aus der XOR-Verknüpfung aller drei Eingänge: a xor b xor cin.',
      'Der Übertrag cout ist 1, sobald mindestens zwei der drei Eingänge 1 sind: (a and b) or (cin and (a xor b)).',
    ],
    starterCode: `-- Aufgabe: 1-Bit Volladdierer
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity fulladder is
  port (
    a    : in  std_logic;
    b    : in  std_logic;
    cin  : in  std_logic;
    sum  : out std_logic;
    cout : out std_logic
  );
end entity fulladder;

architecture Behavioral of fulladder is
begin
  -- TODO: sum und cout implementieren
  sum  <= '0';
  cout <= '0';
end architecture Behavioral;
`,
    solutionCode: `-- Musterlösung: 1-Bit Volladdierer
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity fulladder is
  port (
    a    : in  std_logic;
    b    : in  std_logic;
    cin  : in  std_logic;
    sum  : out std_logic;
    cout : out std_logic
  );
end entity fulladder;

architecture Behavioral of fulladder is
begin
  sum  <= a xor b xor cin;
  cout <= (a and b) or (cin and (a xor b));
end architecture Behavioral;
`,
    testCases: [
      { id: 'tc0', label: '0 + 0 + 0', description: 'sum = 0, cout = 0' },
      { id: 'tc1', label: '0 + 0 + 1', description: 'sum = 1, cout = 0' },
      { id: 'tc2', label: '0 + 1 + 0', description: 'sum = 1, cout = 0' },
      { id: 'tc3', label: '0 + 1 + 1', description: 'sum = 0, cout = 1' },
      { id: 'tc4', label: '1 + 0 + 0', description: 'sum = 1, cout = 0' },
      { id: 'tc5', label: '1 + 0 + 1', description: 'sum = 0, cout = 1' },
      { id: 'tc6', label: '1 + 1 + 0', description: 'sum = 0, cout = 1' },
      { id: 'tc7', label: '1 + 1 + 1', description: 'sum = 1, cout = 1' },
    ],
    testbenchCode: `library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity tb_ex_fulladder is
end entity tb_ex_fulladder;

architecture sim of tb_ex_fulladder is
  signal s_a, s_b, s_cin : std_logic := '0';
  signal s_sum, s_cout   : std_logic;
begin
  uut : entity work.fulladder
    port map (a => s_a, b => s_b, cin => s_cin, sum => s_sum, cout => s_cout);

  stim : process
  begin
    s_a <= '0'; s_b <= '0'; s_cin <= '0'; wait for 10 ns;
    assert s_sum = '0' and s_cout = '0' report "[TC:tc0] Erwartet sum=0, cout=0" severity error;

    s_a <= '0'; s_b <= '0'; s_cin <= '1'; wait for 10 ns;
    assert s_sum = '1' and s_cout = '0' report "[TC:tc1] Erwartet sum=1, cout=0" severity error;

    s_a <= '0'; s_b <= '1'; s_cin <= '0'; wait for 10 ns;
    assert s_sum = '1' and s_cout = '0' report "[TC:tc2] Erwartet sum=1, cout=0" severity error;

    s_a <= '0'; s_b <= '1'; s_cin <= '1'; wait for 10 ns;
    assert s_sum = '0' and s_cout = '1' report "[TC:tc3] Erwartet sum=0, cout=1" severity error;

    s_a <= '1'; s_b <= '0'; s_cin <= '0'; wait for 10 ns;
    assert s_sum = '1' and s_cout = '0' report "[TC:tc4] Erwartet sum=1, cout=0" severity error;

    s_a <= '1'; s_b <= '0'; s_cin <= '1'; wait for 10 ns;
    assert s_sum = '0' and s_cout = '1' report "[TC:tc5] Erwartet sum=0, cout=1" severity error;

    s_a <= '1'; s_b <= '1'; s_cin <= '0'; wait for 10 ns;
    assert s_sum = '0' and s_cout = '1' report "[TC:tc6] Erwartet sum=0, cout=1" severity error;

    s_a <= '1'; s_b <= '1'; s_cin <= '1'; wait for 10 ns;
    assert s_sum = '1' and s_cout = '1' report "[TC:tc7] Erwartet sum=1, cout=1" severity error;

    wait;
  end process stim;
end architecture sim;
`,
  },
  {
    id: 'ex-mux4',
    title: '4-zu-1 Multiplexer',
    difficulty: 'Einstieg',
    topic: 'Multiplexer / Selektion',
    fileName: 'mux4to1.vhd',
    entityName: 'mux4to1',
    description:
      'Schalte eines der vier Eingangsbits d(3 downto 0) abhängig vom 2-Bit-Steuersignal sel(1 downto 0) auf den Ausgang y durch (sel="00" -> d(0), ..., sel="11" -> d(3)).',
    hints: [
      'Nutze eine with ... select-Anweisung oder einen kombinatorischen process(all) mit case sel is.',
      'Denke daran, auch den when others =>-Zweig abzudecken, um Latches zu vermeiden.',
    ],
    starterCode: `-- Aufgabe: 4-zu-1 Multiplexer
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity mux4to1 is
  port (
    d   : in  std_logic_vector(3 downto 0);
    sel : in  std_logic_vector(1 downto 0);
    y   : out std_logic
  );
end entity mux4to1;

architecture Behavioral of mux4to1 is
begin
  -- TODO: Ausgang y anhand von sel zuweisen
  y <= '0';
end architecture Behavioral;
`,
    solutionCode: `-- Musterlösung: 4-zu-1 Multiplexer
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity mux4to1 is
  port (
    d   : in  std_logic_vector(3 downto 0);
    sel : in  std_logic_vector(1 downto 0);
    y   : out std_logic
  );
end entity mux4to1;

architecture Behavioral of mux4to1 is
begin
  with sel select
    y <= d(0) when "00",
         d(1) when "01",
         d(2) when "10",
         d(3) when others;
end architecture Behavioral;
`,
    testCases: [
      { id: 'tc1', label: 'sel = "00"', description: 'y folgt d(0)' },
      { id: 'tc2', label: 'sel = "01"', description: 'y folgt d(1)' },
      { id: 'tc3', label: 'sel = "10"', description: 'y folgt d(2)' },
      { id: 'tc4', label: 'sel = "11"', description: 'y folgt d(3)' },
      { id: 'tc5', label: 'Invertiertes Bitmuster', description: 'y folgt d(2) bei d="1011"' },
    ],
    testbenchCode: `library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity tb_ex_mux4 is
end entity tb_ex_mux4;

architecture sim of tb_ex_mux4 is
  signal s_d   : std_logic_vector(3 downto 0) := "0101";
  signal s_sel : std_logic_vector(1 downto 0) := "00";
  signal s_y   : std_logic;
begin
  uut : entity work.mux4to1
    port map (d => s_d, sel => s_sel, y => s_y);

  stim : process
  begin
    s_d <= "0101"; s_sel <= "00"; wait for 10 ns;
    assert s_y = '1' report "[TC:tc1] Bei d=0101 und sel=00 muss y=1 sein" severity error;

    s_sel <= "01"; wait for 10 ns;
    assert s_y = '0' report "[TC:tc2] Bei d=0101 und sel=01 muss y=0 sein" severity error;

    s_sel <= "10"; wait for 10 ns;
    assert s_y = '1' report "[TC:tc3] Bei d=0101 und sel=10 muss y=1 sein" severity error;

    s_sel <= "11"; wait for 10 ns;
    assert s_y = '0' report "[TC:tc4] Bei d=0101 und sel=11 muss y=0 sein" severity error;

    s_d <= "1011"; s_sel <= "10"; wait for 10 ns;
    assert s_y = '0' report "[TC:tc5] Bei d=1011 und sel=10 muss y=0 sein" severity error;

    wait;
  end process stim;
end architecture sim;
`,
  },
  {
    id: 'ex-counter4',
    title: '4-Bit Zähler mit Enable & Reset',
    difficulty: 'Mittel',
    topic: 'Sequenzielle Logik',
    fileName: 'counter_4bit.vhd',
    entityName: 'counter_4bit',
    description:
      'Entwirf einen synchronen 4-Bit-Aufwärtszähler (rising_edge(clk)). Bei rst = 1 wird count auf "0000" gesetzt; bei en = 1 wird um 1 hochgezählt, bei en = 0 bleibt der Stand erhalten.',
    hints: [
      'Deklariere ein internes Signal cnt : unsigned(3 downto 0) := (others => \'0\');.',
      'Reagiere im Prozess auf rising_edge(clk), prüfe zuerst rst = \'1\', dann elsif en = \'1\' then cnt <= cnt + 1;.',
      'Weise außerhalb des Prozesses count <= std_logic_vector(cnt); zu.',
    ],
    starterCode: `-- Aufgabe: 4-Bit Zähler mit synchronem Reset und Enable
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;
use IEEE.NUMERIC_STD.ALL;

entity counter_4bit is
  port (
    clk   : in  std_logic;
    rst   : in  std_logic;
    en    : in  std_logic;
    count : out std_logic_vector(3 downto 0)
  );
end entity counter_4bit;

architecture Behavioral of counter_4bit is
  signal cnt : unsigned(3 downto 0) := (others => '0');
begin
  -- TODO: Synchronen Prozess für cnt ergänzen
  count <= std_logic_vector(cnt);
end architecture Behavioral;
`,
    solutionCode: `-- Musterlösung: 4-Bit Zähler mit synchronem Reset und Enable
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;
use IEEE.NUMERIC_STD.ALL;

entity counter_4bit is
  port (
    clk   : in  std_logic;
    rst   : in  std_logic;
    en    : in  std_logic;
    count : out std_logic_vector(3 downto 0)
  );
end entity counter_4bit;

architecture Behavioral of counter_4bit is
  signal cnt : unsigned(3 downto 0) := (others => '0');
begin
  process(clk)
  begin
    if rising_edge(clk) then
      if rst = '1' then
        cnt <= (others => '0');
      elsif en = '1' then
        cnt <= cnt + 1;
      end if;
    end if;
  end process;

  count <= std_logic_vector(cnt);
end architecture Behavioral;
`,
    testCases: [
      { id: 'tc1', label: 'Synchroner Reset', description: 'rst=1 setzt count auf 0000' },
      { id: 'tc2', label: '1 Takt mit en=1', description: 'count steigt auf 0001' },
      { id: 'tc3', label: '2 weitere Takte', description: 'count steigt auf 0011' },
      { id: 'tc4', label: 'Halten mit en=0', description: 'count bleibt 0011 trotz Takt' },
      { id: 'tc5', label: 'Reset im Betrieb', description: 'rst=1 setzt count wieder auf 0000' },
    ],
    testbenchCode: `library IEEE;
use IEEE.STD_LOGIC_1164.ALL;
use IEEE.NUMERIC_STD.ALL;

entity tb_ex_counter4 is
end entity tb_ex_counter4;

architecture sim of tb_ex_counter4 is
  signal s_clk   : std_logic := '0';
  signal s_rst   : std_logic := '1';
  signal s_en    : std_logic := '0';
  signal s_count : std_logic_vector(3 downto 0);
begin
  uut : entity work.counter_4bit
    port map (clk => s_clk, rst => s_rst, en => s_en, count => s_count);

  clk_proc : process
  begin
    s_clk <= '0';
    wait for 5 ns;
    s_clk <= '1';
    wait for 5 ns;
  end process clk_proc;

  stim : process
  begin
    s_rst <= '1'; s_en <= '1'; wait for 10 ns;
    assert s_count = "0000" report "[TC:tc1] Nach Reset muss count=0000 sein" severity error;

    s_rst <= '0'; s_en <= '1'; wait for 10 ns;
    assert s_count = "0001" report "[TC:tc2] Nach 1 Takt mit en=1 muss count=0001 sein" severity error;

    wait for 20 ns;
    assert s_count = "0011" report "[TC:tc3] Nach 3 Takten muss count=0011 sein" severity error;

    s_en <= '0'; wait for 20 ns;
    assert s_count = "0011" report "[TC:tc4] Bei en=0 darf count nicht weiterzaehlen" severity error;

    s_rst <= '1'; wait for 10 ns;
    assert s_count = "0000" report "[TC:tc5] Reset muss count wieder auf 0000 setzen" severity error;

    wait;
  end process stim;
end architecture sim;
`,
  },
  {
    id: 'ex-debouncer',
    title: 'Taster-Entpreller (3-Takt-Debouncer)',
    difficulty: 'Fortgeschritten',
    topic: 'Entprellung / Schieberegister',
    fileName: 'debouncer.vhd',
    entityName: 'debouncer',
    description:
      'Filtere kurzes Taster-Prellen auf btn_in heraus. btn_out darf erst auf 1 wechseln, wenn btn_in an 3 aufeinanderfolgenden steigenden Taktflanken stabil 1 ist (und ebenso erst auf 0 nach 3 stabilen 0-Takten). Du kannst deine Lösung anschließend direkt auf dem Virtuellen Board mit aktivem Bounce-Schalter testen.',
    hints: [
      'Speichere die letzten zwei Abtastwerte in Flip-Flops s0 und s1 (bei rising_edge(clk)).',
      'Wenn btn_in = \'1\' and s0 = \'1\' and s1 = \'1\', dann setze out_reg <= \'1\'.',
      'Analog bei drei Nullen (btn_in = \'0\' and s0 = \'0\' and s1 = \'0\') setze out_reg <= \'0\'.',
    ],
    starterCode: `-- Aufgabe: 3-Takt Taster-Entpreller (Debouncer)
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity debouncer is
  port (
    clk     : in  std_logic;
    rst     : in  std_logic;
    btn_in  : in  std_logic;
    btn_out : out std_logic
  );
end entity debouncer;

architecture Behavioral of debouncer is
  signal s0, s1  : std_logic := '0';
  signal out_reg : std_logic := '0';
begin
  -- TODO: Schieberegister & Entprell-Logik bei rising_edge(clk)
  btn_out <= out_reg;
end architecture Behavioral;
`,
    solutionCode: `-- Musterlösung: 3-Takt Taster-Entpreller (Debouncer)
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity debouncer is
  port (
    clk     : in  std_logic;
    rst     : in  std_logic;
    btn_in  : in  std_logic;
    btn_out : out std_logic
  );
end entity debouncer;

architecture Behavioral of debouncer is
  signal s0, s1  : std_logic := '0';
  signal out_reg : std_logic := '0';
begin
  process(clk)
  begin
    if rising_edge(clk) then
      if rst = '1' then
        s0      <= '0';
        s1      <= '0';
        out_reg <= '0';
      else
        s0 <= btn_in;
        s1 <= s0;
        if btn_in = '1' and s0 = '1' and s1 = '1' then
          out_reg <= '1';
        elsif btn_in = '0' and s0 = '0' and s1 = '0' then
          out_reg <= '0';
        end if;
      end if;
    end if;
  end process;

  btn_out <= out_reg;
end architecture Behavioral;
`,
    testCases: [
      { id: 'tc1', label: 'Reset-Zustand', description: 'btn_out startet bei 0' },
      { id: 'tc2', label: 'Prell-Impulse ignorieren', description: '1-0-1-0-Wechsel lassen btn_out auf 0' },
      { id: 'tc3', label: 'Stabiles Drücken (3 Takte)', description: 'Nach 3 Takten btn_in=1 wird btn_out=1' },
      { id: 'tc4', label: 'Loslass-Prellen ignorieren', description: 'Kurzes 0-1-Prellen hält btn_out auf 1' },
      { id: 'tc5', label: 'Stabiles Loslassen (3 Takte)', description: 'Nach 3 Takten btn_in=0 wird btn_out=0' },
    ],
    testbenchCode: `library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity tb_ex_debouncer is
end entity tb_ex_debouncer;

architecture sim of tb_ex_debouncer is
  signal s_clk     : std_logic := '0';
  signal s_rst     : std_logic := '1';
  signal s_btn_in  : std_logic := '0';
  signal s_btn_out : std_logic;
begin
  uut : entity work.debouncer
    port map (clk => s_clk, rst => s_rst, btn_in => s_btn_in, btn_out => s_btn_out);

  clk_proc : process
  begin
    s_clk <= '0';
    wait for 5 ns;
    s_clk <= '1';
    wait for 5 ns;
  end process clk_proc;

  stim : process
  begin
    s_rst <= '1'; s_btn_in <= '0'; wait for 10 ns;
    assert s_btn_out = '0' report "[TC:tc1] Nach Reset muss btn_out=0 sein" severity error;

    s_rst <= '0';
    -- Prellen: 1, 0, 1, 0
    s_btn_in <= '1'; wait for 10 ns;
    s_btn_in <= '0'; wait for 10 ns;
    s_btn_in <= '1'; wait for 10 ns;
    s_btn_in <= '0'; wait for 10 ns;
    assert s_btn_out = '0' report "[TC:tc2] Prell-Bursts duerfen btn_out nicht auf 1 schalten" severity error;

    -- 3 stabile Takte '1'
    s_btn_in <= '1'; wait for 30 ns;
    assert s_btn_out = '1' report "[TC:tc3] Nach 3 stabilen 1-Takten muss btn_out=1 sein" severity error;

    -- Loslass-Prellen: 0, 1
    s_btn_in <= '0'; wait for 10 ns;
    s_btn_in <= '1'; wait for 10 ns;
    assert s_btn_out = '1' report "[TC:tc4] Kurzes Loslass-Prellen darf btn_out nicht loeschen" severity error;

    -- 3 stabile Takte '0'
    s_btn_in <= '0'; wait for 30 ns;
    assert s_btn_out = '0' report "[TC:tc5] Nach 3 stabilen 0-Takten muss btn_out=0 sein" severity error;

    wait;
  end process stim;
end architecture sim;
`,
  },
  {
    id: 'ex-hex7seg',
    title: '7-Segment Hex-Decoder',
    difficulty: 'Mittel',
    topic: 'Decoder / Lookup-Table',
    fileName: 'hex_to_7seg.vhd',
    entityName: 'hex_to_7seg',
    description:
      'Dekodiere den 4-Bit-Wert hex_in(3 downto 0) in das 7-Bit-Segmentmuster seg(6 downto 0) für die aktiv-hohe 7-Segment-Anzeige (Bit-Reihenfolge a b c d e f g).',
    hints: [
      'Bit 6 entspricht Segment a (oben), Bit 0 entspricht Segment g (Mitte): z. B. "1111110" für 0.',
      'Nutze with hex_in select seg <= ... und prüfe das Ergebnis visuell auf dem Virtuellen Board.',
    ],
    starterCode: `-- Aufgabe: 7-Segment Hex-Decoder (aktiv-high: a b c d e f g)
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity hex_to_7seg is
  port (
    hex_in : in  std_logic_vector(3 downto 0);
    seg    : out std_logic_vector(6 downto 0)
  );
end entity hex_to_7seg;

architecture Behavioral of hex_to_7seg is
begin
  -- TODO: Hex-Werte 0..F auf seg(6 downto 0) abbilden
  seg <= "0000000";
end architecture Behavioral;
`,
    solutionCode: `-- Musterlösung: 7-Segment Hex-Decoder (aktiv-high: a b c d e f g)
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity hex_to_7seg is
  port (
    hex_in : in  std_logic_vector(3 downto 0);
    seg    : out std_logic_vector(6 downto 0)
  );
end entity hex_to_7seg;

architecture Behavioral of hex_to_7seg is
begin
  with hex_in select
    seg <= "1111110" when "0000", -- 0
           "0110000" when "0001", -- 1
           "1101101" when "0010", -- 2
           "1111001" when "0011", -- 3
           "0110011" when "0100", -- 4
           "1011011" when "0101", -- 5
           "1011111" when "0110", -- 6
           "1110000" when "0111", -- 7
           "1111111" when "1000", -- 8
           "1111011" when "1001", -- 9
           "1110111" when "1010", -- A
           "0011111" when "1011", -- b
           "1001110" when "1100", -- C
           "0111101" when "1101", -- d
           "1001111" when "1110", -- E
           "1000111" when others; -- F
end architecture Behavioral;
`,
    testCases: [
      { id: 'tc0', label: 'Ziffer 0', description: 'seg = "1111110"' },
      { id: 'tc1', label: 'Ziffer 1', description: 'seg = "0110000"' },
      { id: 'tc4', label: 'Ziffer 4', description: 'seg = "0110011"' },
      { id: 'tc8', label: 'Ziffer 8', description: 'seg = "1111111"' },
      { id: 'tcA', label: 'Hex A', description: 'seg = "1110111"' },
      { id: 'tcF', label: 'Hex F', description: 'seg = "1000111"' },
    ],
    testbenchCode: `library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity tb_ex_hex7seg is
end entity tb_ex_hex7seg;

architecture sim of tb_ex_hex7seg is
  signal s_hex : std_logic_vector(3 downto 0) := "0000";
  signal s_seg : std_logic_vector(6 downto 0);
begin
  uut : entity work.hex_to_7seg
    port map (hex_in => s_hex, seg => s_seg);

  stim : process
  begin
    s_hex <= "0000"; wait for 10 ns;
    assert s_seg = "1111110" report "[TC:tc0] Ziffer 0 erwartet 1111110" severity error;

    s_hex <= "0001"; wait for 10 ns;
    assert s_seg = "0110000" report "[TC:tc1] Ziffer 1 erwartet 0110000" severity error;

    s_hex <= "0100"; wait for 10 ns;
    assert s_seg = "0110011" report "[TC:tc4] Ziffer 4 erwartet 0110011" severity error;

    s_hex <= "1000"; wait for 10 ns;
    assert s_seg = "1111111" report "[TC:tc8] Ziffer 8 erwartet 1111111" severity error;

    s_hex <= "1010"; wait for 10 ns;
    assert s_seg = "1110111" report "[TC:tcA] Hex A erwartet 1110111" severity error;

    s_hex <= "1111"; wait for 10 ns;
    assert s_seg = "1000111" report "[TC:tcF] Hex F erwartet 1000111" severity error;

    wait;
  end process stim;
end architecture sim;
`,
  },
];

export function evaluateExercise(exercise: LabExercise, userFiles: VhdlFile[]): ExerciseCheckResult {
  const designFiles = userFiles.filter((f) => !f.category || f.category === 'design');
  const tbFile: VhdlFile = {
    id: `ex_tb_${exercise.id}`,
    name: `tb_${exercise.entityName}.vhd`,
    category: 'simulation',
    content: exercise.testbenchCode,
  };

  const runResult = runTestbenchSimulation(designFiles, tbFile, 'zero');
  const compileErrors = runResult.project.diagnostics.filter((d) => d.severity === 'error');
  const hasCompileBlock = compileErrors.length > 0 || runResult.stepsExecuted === 0;

  const results: ExerciseTestCaseResult[] = exercise.testCases.map((tc) => {
    if (hasCompileBlock) {
      return {
        id: tc.id,
        label: tc.label,
        description: tc.description,
        passed: false,
        message:
          compileErrors[0]?.message ??
          `Entity '${exercise.entityName}' konnte nicht simuliert werden.`,
      };
    }

    const marker = `[TC:${tc.id}]`;
    const failLog = runResult.logs.find(
      (l) => l.severity === 'error' && l.message.includes(marker)
    );

    if (failLog) {
      return {
        id: tc.id,
        label: tc.label,
        description: tc.description,
        passed: false,
        message: failLog.message.replace(marker, '').trim(),
      };
    }

    return {
      id: tc.id,
      label: tc.label,
      description: tc.description,
      passed: true,
    };
  });

  const passedCount = results.filter((r) => r.passed).length;
  return {
    exerciseId: exercise.id,
    passedCount,
    totalCount: results.length,
    allPassed: passedCount === results.length && !hasCompileBlock,
    compileErrors,
    results,
    runResult,
  };
}
