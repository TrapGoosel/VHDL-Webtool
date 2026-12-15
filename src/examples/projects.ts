import { VhdlFile } from '../vhdl/types';

export interface ExampleProject {
  id: string;
  name: string;
  subtitle: string;
  topEntity?: string;
  files: VhdlFile[];
}

export const EXAMPLE_PROJECTS: ExampleProject[] = [
  {
    id: 'ampel-multi',
    name: 'Ampelsteuerung (Multi-File)',
    subtitle: '4 Dateien: Timer, FSM, 7-Segment Decoder & Top-Level',
    topEntity: 'top_ampel',
    files: [
      {
        id: 'ampel-timer',
        name: 'timer.vhd',
        content: `library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity timer is
  generic (
    MAX_COUNT : integer := 3
  );
  port (
    clk       : in  std_logic;
    rst       : in  std_logic;
    load      : in  std_logic;
    load_val  : in  std_logic_vector(3 downto 0);
    done      : out std_logic;
    count_out : out std_logic_vector(3 downto 0)
  );
end entity timer;

architecture rtl of timer is
  signal cnt : unsigned(3 downto 0) := to_unsigned(MAX_COUNT, 4);
begin
  process(clk, rst)
  begin
    if rst = '1' then
      cnt <= to_unsigned(MAX_COUNT, 4);
    elsif rising_edge(clk) then
      if load = '1' then
        cnt <= unsigned(load_val);
      elsif cnt > 0 then
        cnt <= cnt - 1;
      end if;
    end if;
  end process;

  done <= '1' when cnt = 0 else '0';
  count_out <= std_logic_vector(cnt);
end architecture rtl;
`,
      },
      {
        id: 'ampel-fsm',
        name: 'traffic_fsm.vhd',
        content: `library ieee;
use ieee.std_logic_1164.all;

entity traffic_fsm is
  port (
    clk        : in  std_logic;
    rst        : in  std_logic;
    ped_req    : in  std_logic;
    night_mode : in  std_logic;
    timer_done : in  std_logic;
    timer_load : out std_logic;
    timer_val  : out std_logic_vector(3 downto 0);
    led_red    : out std_logic;
    led_yellow : out std_logic;
    led_green  : out std_logic;
    ped_green  : out std_logic
  );
end entity traffic_fsm;

architecture rtl of traffic_fsm is
  type t_state is (S_RED, S_RED_YELLOW, S_GREEN, S_YELLOW, S_NIGHT);
  signal state     : t_state := S_RED;
  signal blink_bit : std_logic := '0';
  signal ped_latch : std_logic := '0';
begin
  process(clk, rst)
  begin
    if rst = '1' then
      state     <= S_RED;
      blink_bit <= '0';
      ped_latch <= '0';
    elsif rising_edge(clk) then
      blink_bit <= not blink_bit;
      if ped_req = '1' then
        ped_latch <= '1';
      end if;

      if night_mode = '1' then
        state <= S_NIGHT;
      else
        case state is
          when S_RED =>
            if timer_done = '1' then
              state     <= S_RED_YELLOW;
              ped_latch <= '0';
            end if;
          when S_RED_YELLOW =>
            state <= S_GREEN;
          when S_GREEN =>
            if timer_done = '1' then
              state <= S_YELLOW;
            end if;
          when S_YELLOW =>
            state <= S_RED;
          when S_NIGHT =>
            if night_mode = '0' then
              state <= S_RED;
            end if;
        end case;
      end if;
    end if;
  end process;

  -- Moore/Mealy Ausgaenge & Timer-Nachladen
  process(state, timer_done, blink_bit, ped_latch, ped_req, night_mode)
  begin
    led_red    <= '0';
    led_yellow <= '0';
    led_green  <= '0';
    ped_green  <= '0';
    timer_load <= '0';
    timer_val  <= "0011";

    case state is
      when S_RED =>
        led_red <= '1';
        if ped_latch = '1' or ped_req = '1' then
          ped_green <= '1';
        end if;
        if timer_done = '1' then
          timer_load <= '1';
          timer_val  <= "0000";
        end if;

      when S_RED_YELLOW =>
        led_red    <= '1';
        led_yellow <= '1';
        timer_load <= '1';
        timer_val  <= "0011";

      when S_GREEN =>
        led_green <= '1';
        if timer_done = '1' then
          timer_load <= '1';
          timer_val  <= "0000";
        end if;

      when S_YELLOW =>
        led_yellow <= '1';
        timer_load <= '1';
        timer_val  <= "0011";

      when S_NIGHT =>
        led_yellow <= blink_bit;
        if night_mode = '0' then
          timer_load <= '1';
          timer_val  <= "0011";
        end if;
    end case;
  end process;
end architecture rtl;
`,
      },
      {
        id: 'ampel-seg7',
        name: 'seven_seg_dec.vhd',
        content: `library ieee;
use ieee.std_logic_1164.all;

entity seven_seg_dec is
  port (
    digit   : in  std_logic_vector(3 downto 0);
    seg_out : out std_logic_vector(6 downto 0) -- a b c d e f g (active high)
  );
end entity seven_seg_dec;

architecture rtl of seven_seg_dec is
begin
  with digit select seg_out <=
    "1111110" when "0000", -- 0
    "0110000" when "0001", -- 1
    "1101101" when "0010", -- 2
    "1111001" when "0011", -- 3
    "0110011" when "0100", -- 4
    "1011011" when "0101", -- 5
    "1011111" when "0110", -- 6
    "1110000" when "0111", -- 7
    "1111111" when "1000", -- 8
    "1111011" when "1001", -- 9
    "0000001" when others; -- '-'
end architecture rtl;
`,
      },
      {
        id: 'ampel-top',
        name: 'top_ampel.vhd',
        content: `library ieee;
use ieee.std_logic_1164.all;

entity top_ampel is
  port (
    clk        : in  std_logic;
    rst        : in  std_logic;
    ped_req    : in  std_logic;
    night_mode : in  std_logic;
    led_red    : out std_logic;
    led_yellow : out std_logic;
    led_green  : out std_logic;
    ped_green  : out std_logic;
    seg_out    : out std_logic_vector(6 downto 0)
  );
end entity top_ampel;

architecture structural of top_ampel is
  signal s_timer_done  : std_logic;
  signal s_timer_load  : std_logic;
  signal s_timer_val   : std_logic_vector(3 downto 0);
  signal s_timer_count : std_logic_vector(3 downto 0);
begin
  u_timer : entity work.timer
    generic map (
      MAX_COUNT => 3
    )
    port map (
      clk       => clk,
      rst       => rst,
      load      => s_timer_load,
      load_val  => s_timer_val,
      done      => s_timer_done,
      count_out => s_timer_count
    );

  u_fsm : entity work.traffic_fsm
    port map (
      clk        => clk,
      rst        => rst,
      ped_req    => ped_req,
      night_mode => night_mode,
      timer_done => s_timer_done,
      timer_load => s_timer_load,
      timer_val  => s_timer_val,
      led_red    => led_red,
      led_yellow => led_yellow,
      led_green  => led_green,
      ped_green  => ped_green
    );

  u_seg7 : entity work.seven_seg_dec
    port map (
      digit   => s_timer_count,
      seg_out => seg_out
    );
end architecture structural;
`,
      },
      {
        id: 'ampel-xdc',
        name: 'cmod_a7_ampel.xdc',
        category: 'constraint',
        content: `## Digilent Cmod A7-15T (Xilinx Artix-7 xc7a15tcpg236-1)
## Labor Digitaltechnik HKA - Ampelsteuerung

set_property -dict { PACKAGE_PIN L17 IOSTANDARD LVCMOS33 } [get_ports { clk }]
create_clock -add -name sys_clk_pin -period 83.33 -waveform {0 41.66} [get_ports { clk }]

set_property -dict { PACKAGE_PIN A18 IOSTANDARD LVCMOS33 } [get_ports { rst }]
set_property -dict { PACKAGE_PIN B18 IOSTANDARD LVCMOS33 } [get_ports { ped_req }]
set_property -dict { PACKAGE_PIN M3  IOSTANDARD LVCMOS33 } [get_ports { night_mode }]

set_property -dict { PACKAGE_PIN C17 IOSTANDARD LVCMOS33 } [get_ports { led_red }]
set_property -dict { PACKAGE_PIN A17 IOSTANDARD LVCMOS33 } [get_ports { led_yellow }]
set_property -dict { PACKAGE_PIN B16 IOSTANDARD LVCMOS33 } [get_ports { led_green }]
set_property -dict { PACKAGE_PIN C16 IOSTANDARD LVCMOS33 } [get_ports { ped_green }]

set_property -dict { PACKAGE_PIN G17 IOSTANDARD LVCMOS33 } [get_ports { seg_out[6] }]
set_property -dict { PACKAGE_PIN G19 IOSTANDARD LVCMOS33 } [get_ports { seg_out[5] }]
set_property -dict { PACKAGE_PIN N18 IOSTANDARD LVCMOS33 } [get_ports { seg_out[4] }]
set_property -dict { PACKAGE_PIN L18 IOSTANDARD LVCMOS33 } [get_ports { seg_out[3] }]
set_property -dict { PACKAGE_PIN H17 IOSTANDARD LVCMOS33 } [get_ports { seg_out[2] }]
set_property -dict { PACKAGE_PIN H19 IOSTANDARD LVCMOS33 } [get_ports { seg_out[1] }]
set_property -dict { PACKAGE_PIN J19 IOSTANDARD LVCMOS33 } [get_ports { seg_out[0] }]
`,
      },
      {
        id: 'ampel-tb',
        name: 'tb_top_ampel.vhd',
        category: 'simulation',
        content: `-- VHDL-2008 Testbench · Labor Digitaltechnik HKA
library ieee;
use ieee.std_logic_1164.all;

entity tb_top_ampel is
end entity tb_top_ampel;

architecture sim of tb_top_ampel is
  signal s_clk        : std_logic := '0';
  signal s_rst        : std_logic := '0';
  signal s_ped_req    : std_logic := '0';
  signal s_night_mode : std_logic := '0';
  signal s_led_red    : std_logic;
  signal s_led_yellow : std_logic;
  signal s_led_green  : std_logic;
  signal s_ped_green  : std_logic;
  signal s_seg_out    : std_logic_vector(6 downto 0);
begin
  uut : entity work.top_ampel
    port map (
      clk        => s_clk,
      rst        => s_rst,
      ped_req    => s_ped_req,
      night_mode => s_night_mode,
      led_red    => s_led_red,
      led_yellow => s_led_yellow,
      led_green  => s_led_green,
      ped_green  => s_ped_green,
      seg_out    => s_seg_out
    );

  clk_proc : process
  begin
    s_clk <= '0';
    wait for 5 ns;
    s_clk <= '1';
    wait for 5 ns;
  end process clk_proc;

  stim_proc : process
  begin
    s_rst <= '1';
    wait for 20 ns;
    s_rst <= '0';
    assert s_led_red = '1' report "Erwartet: Rotphase nach Reset" severity error;

    s_ped_req <= '1';
    wait for 20 ns;
    s_ped_req <= '0';
    wait for 80 ns;

    report "Ampelsteuerung Testbench erfolgreich abgeschlossen" severity note;
    wait;
  end process stim_proc;
end architecture sim;
`,
      },
    ],
  },
  {
    id: 'mini-cpu',
    name: '8-Bit Mini-CPU & ALU',
    subtitle: '4 Dateien: Package, ALU, Register-File & Control-FSM',
    topEntity: 'cpu_top',
    files: [
      {
        id: 'cpu-pkg',
        name: 'cpu_pkg.vhd',
        content: `library ieee;
use ieee.std_logic_1164.all;

package cpu_pkg is
  type t_cpu_state is (S_FETCH, S_EXEC, S_WB);

  constant OP_ADD : std_logic_vector(2 downto 0) := "000";
  constant OP_SUB : std_logic_vector(2 downto 0) := "001";
  constant OP_AND : std_logic_vector(2 downto 0) := "010";
  constant OP_OR  : std_logic_vector(2 downto 0) := "011";
  constant OP_XOR : std_logic_vector(2 downto 0) := "100";
  constant OP_SHL : std_logic_vector(2 downto 0) := "101";
end package cpu_pkg;
`,
      },
      {
        id: 'cpu-alu',
        name: 'alu.vhd',
        content: `library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;
use work.cpu_pkg.all;

entity alu is
  port (
    op     : in  std_logic_vector(2 downto 0);
    a      : in  std_logic_vector(7 downto 0);
    b      : in  std_logic_vector(7 downto 0);
    result : out std_logic_vector(7 downto 0);
    zero   : out std_logic;
    carry  : out std_logic
  );
end entity alu;

architecture rtl of alu is
  signal res_ext : unsigned(8 downto 0);
begin
  process(op, a, b)
  begin
    res_ext <= (others => '0');
    case op is
      when OP_ADD =>
        res_ext <= ('0' & unsigned(a)) + ('0' & unsigned(b));
      when OP_SUB =>
        res_ext <= ('0' & unsigned(a)) - ('0' & unsigned(b));
      when OP_AND =>
        res_ext <= '0' & (unsigned(a) and unsigned(b));
      when OP_OR =>
        res_ext <= '0' & (unsigned(a) or unsigned(b));
      when OP_XOR =>
        res_ext <= '0' & (unsigned(a) xor unsigned(b));
      when OP_SHL =>
        res_ext <= unsigned(a) & '0';
      when others =>
        res_ext <= '0' & unsigned(a);
    end case;
  end process;

  result <= std_logic_vector(res_ext(7 downto 0));
  carry  <= res_ext(8);
  zero   <= '1' when res_ext(7 downto 0) = "00000000" else '0';
end architecture rtl;
`,
      },
      {
        id: 'cpu-regfile',
        name: 'regfile.vhd',
        content: `library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity regfile is
  port (
    clk   : in  std_logic;
    rst   : in  std_logic;
    we    : in  std_logic;
    addr  : in  std_logic_vector(1 downto 0);
    wdata : in  std_logic_vector(7 downto 0);
    rdata : out std_logic_vector(7 downto 0)
  );
end entity regfile;

architecture rtl of regfile is
  type t_regs is array (0 to 3) of std_logic_vector(7 downto 0);
  signal regs : t_regs := (others => (others => '0'));
begin
  process(clk, rst)
  begin
    if rst = '1' then
      regs <= (others => (others => '0'));
    elsif rising_edge(clk) then
      if we = '1' then
        regs(to_integer(unsigned(addr))) <= wdata;
      end if;
    end if;
  end process;

  rdata <= regs(to_integer(unsigned(addr)));
end architecture rtl;
`,
      },
      {
        id: 'cpu-top',
        name: 'cpu_top.vhd',
        content: `library ieee;
use ieee.std_logic_1164.all;
use work.cpu_pkg.all;

entity cpu_top is
  port (
    clk       : in  std_logic;
    rst       : in  std_logic;
    step_en   : in  std_logic;
    opcode    : in  std_logic_vector(2 downto 0);
    reg_sel   : in  std_logic_vector(1 downto 0);
    operand_b : in  std_logic_vector(7 downto 0);
    acc_out   : out std_logic_vector(7 downto 0);
    reg_out   : out std_logic_vector(7 downto 0);
    zero_flag : out std_logic;
    carry_out : out std_logic
  );
end entity cpu_top;

architecture rtl of cpu_top is
  signal state      : t_cpu_state := S_FETCH;
  signal acc_reg    : std_logic_vector(7 downto 0) := x"05";
  signal alu_res    : std_logic_vector(7 downto 0);
  signal alu_zero   : std_logic;
  signal alu_carry  : std_logic;
  signal rf_we      : std_logic;
  signal rf_rdata   : std_logic_vector(7 downto 0);
begin
  u_alu : entity work.alu
    port map (
      op     => opcode,
      a      => acc_reg,
      b      => operand_b,
      result => alu_res,
      zero   => alu_zero,
      carry  => alu_carry
    );

  u_regfile : entity work.regfile
    port map (
      clk   => clk,
      rst   => rst,
      we    => rf_we,
      addr  => reg_sel,
      wdata => acc_reg,
      rdata => rf_rdata
    );

  process(clk, rst)
  begin
    if rst = '1' then
      state   <= S_FETCH;
      acc_reg <= x"05";
    elsif rising_edge(clk) then
      case state is
        when S_FETCH =>
          if step_en = '1' then
            state <= S_EXEC;
          end if;
        when S_EXEC =>
          acc_reg <= alu_res;
          state   <= S_WB;
        when S_WB =>
          state <= S_FETCH;
      end case;
    end if;
  end process;

  rf_we     <= '1' when state = S_WB else '0';
  acc_out   <= acc_reg;
  reg_out   <= rf_rdata;
  zero_flag <= alu_zero;
  carry_out <= alu_carry;
end architecture rtl;
`,
      },
      {
        id: 'cpu-xdc',
        name: 'cmod_a7_cpu.xdc',
        category: 'constraint',
        content: `## Digilent Cmod A7-15T (Xilinx Artix-7 xc7a15tcpg236-1)
set_property -dict { PACKAGE_PIN L17 IOSTANDARD LVCMOS33 } [get_ports { clk }]
create_clock -add -name sys_clk_pin -period 83.33 -waveform {0 41.66} [get_ports { clk }]
set_property -dict { PACKAGE_PIN A18 IOSTANDARD LVCMOS33 } [get_ports { rst }]
set_property -dict { PACKAGE_PIN B18 IOSTANDARD LVCMOS33 } [get_ports { step_en }]
set_property -dict { PACKAGE_PIN M3  IOSTANDARD LVCMOS33 } [get_ports { opcode[0] }]
set_property -dict { PACKAGE_PIN L3  IOSTANDARD LVCMOS33 } [get_ports { opcode[1] }]
set_property -dict { PACKAGE_PIN A16 IOSTANDARD LVCMOS33 } [get_ports { opcode[2] }]
set_property -dict { PACKAGE_PIN A17 IOSTANDARD LVCMOS33 } [get_ports { zero_flag }]
set_property -dict { PACKAGE_PIN C16 IOSTANDARD LVCMOS33 } [get_ports { carry_out }]
`,
      },
      {
        id: 'cpu-tb',
        name: 'tb_cpu_top.vhd',
        category: 'simulation',
        content: `-- VHDL-2008 Testbench · 8-Bit Mini-CPU
library ieee;
use ieee.std_logic_1164.all;

entity tb_cpu_top is
end entity tb_cpu_top;

architecture sim of tb_cpu_top is
  signal s_clk       : std_logic := '0';
  signal s_rst       : std_logic := '0';
  signal s_step_en   : std_logic := '0';
  signal s_opcode    : std_logic_vector(2 downto 0) := "000";
  signal s_reg_sel   : std_logic_vector(1 downto 0) := "00";
  signal s_operand_b : std_logic_vector(7 downto 0) := x"03";
  signal s_acc_out   : std_logic_vector(7 downto 0);
  signal s_reg_out   : std_logic_vector(7 downto 0);
  signal s_zero_flag : std_logic;
  signal s_carry_out : std_logic;
begin
  uut : entity work.cpu_top
    port map (
      clk       => s_clk,
      rst       => s_rst,
      step_en   => s_step_en,
      opcode    => s_opcode,
      reg_sel   => s_reg_sel,
      operand_b => s_operand_b,
      acc_out   => s_acc_out,
      reg_out   => s_reg_out,
      zero_flag => s_zero_flag,
      carry_out => s_carry_out
    );

  clk_proc : process
  begin
    s_clk <= '0';
    wait for 5 ns;
    s_clk <= '1';
    wait for 5 ns;
  end process clk_proc;

  stim_proc : process
  begin
    s_rst <= '1';
    wait for 10 ns;
    s_rst <= '0';
    s_step_en <= '1';
    wait for 40 ns;
    assert s_acc_out = x"08" report "ADD 5 + 3 sollte 8 ergeben" severity error;
    report "Mini-CPU Testbench abgeschlossen" severity note;
    wait;
  end process stim_proc;
end architecture sim;
`,
      },
    ],
  },
  {
    id: 'bcd-counter',
    name: 'BCD Zähler & 7-Segment',
    subtitle: '3 Dateien: Kaskadierter 2-stelliger BCD-Zähler (00..99)',
    topEntity: 'counter_top',
    files: [
      {
        id: 'bcd-cnt',
        name: 'bcd_counter.vhd',
        content: `library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity bcd_counter is
  port (
    clk       : in  std_logic;
    rst       : in  std_logic;
    en        : in  std_logic;
    up_down   : in  std_logic; -- '1' = hoch, '0' = runter
    digit_out : out std_logic_vector(3 downto 0);
    carry_out : out std_logic
  );
end entity bcd_counter;

architecture rtl of bcd_counter is
  signal val : unsigned(3 downto 0) := "0000";
begin
  process(clk, rst)
  begin
    if rst = '1' then
      val <= "0000";
    elsif rising_edge(clk) then
      if en = '1' then
        if up_down = '1' then
          if val = 9 then
            val <= "0000";
          else
            val <= val + 1;
          end if;
        else
          if val = 0 then
            val <= "1001";
          else
            val <= val - 1;
          end if;
        end if;
      end if;
    end if;
  end process;

  digit_out <= std_logic_vector(val);
  carry_out <= '1' when (en = '1' and ((up_down = '1' and val = 9) or (up_down = '0' and val = 0))) else '0';
end architecture rtl;
`,
      },
      {
        id: 'bcd-seg',
        name: 'seg7_decoder.vhd',
        content: `library ieee;
use ieee.std_logic_1164.all;

entity seg7_decoder is
  port (
    bcd : in  std_logic_vector(3 downto 0);
    seg : out std_logic_vector(6 downto 0)
  );
end entity seg7_decoder;

architecture rtl of seg7_decoder is
begin
  with bcd select seg <=
    "1111110" when "0000", -- 0
    "0110000" when "0001", -- 1
    "1101101" when "0010", -- 2
    "1111001" when "0011", -- 3
    "0110011" when "0100", -- 4
    "1011011" when "0101", -- 5
    "1011111" when "0110", -- 6
    "1110000" when "0111", -- 7
    "1111111" when "1000", -- 8
    "1111011" when "1001", -- 9
    "0000000" when others;
end architecture rtl;
`,
      },
      {
        id: 'bcd-top',
        name: 'counter_top.vhd',
        content: `library ieee;
use ieee.std_logic_1164.all;

entity counter_top is
  port (
    clk       : in  std_logic;
    rst       : in  std_logic;
    en        : in  std_logic;
    up_down   : in  std_logic;
    seg_tens  : out std_logic_vector(6 downto 0);
    seg_ones  : out std_logic_vector(6 downto 0);
    carry_top : out std_logic
  );
end entity counter_top;

architecture structural of counter_top is
  signal d_ones  : std_logic_vector(3 downto 0);
  signal d_tens  : std_logic_vector(3 downto 0);
  signal c_ones  : std_logic;
begin
  u_ones : entity work.bcd_counter
    port map (
      clk       => clk,
      rst       => rst,
      en        => en,
      up_down   => up_down,
      digit_out => d_ones,
      carry_out => c_ones
    );

  u_tens : entity work.bcd_counter
    port map (
      clk       => clk,
      rst       => rst,
      en        => c_ones,
      up_down   => up_down,
      digit_out => d_tens,
      carry_out => carry_top
    );

  u_dec_ones : entity work.seg7_decoder
    port map (bcd => d_ones, seg => seg_ones);

  u_dec_tens : entity work.seg7_decoder
    port map (bcd => d_tens, seg => seg_tens);
end architecture structural;
`,
      },
      {
        id: 'bcd-xdc',
        name: 'cmod_a7_counter.xdc',
        category: 'constraint',
        content: `## Digilent Cmod A7-15T (Xilinx Artix-7 xc7a15tcpg236-1)
set_property -dict { PACKAGE_PIN L17 IOSTANDARD LVCMOS33 } [get_ports { clk }]
create_clock -add -name sys_clk_pin -period 83.33 -waveform {0 41.66} [get_ports { clk }]
set_property -dict { PACKAGE_PIN A18 IOSTANDARD LVCMOS33 } [get_ports { rst }]
set_property -dict { PACKAGE_PIN M3  IOSTANDARD LVCMOS33 } [get_ports { en }]
set_property -dict { PACKAGE_PIN L3  IOSTANDARD LVCMOS33 } [get_ports { up_down }]
set_property -dict { PACKAGE_PIN A17 IOSTANDARD LVCMOS33 } [get_ports { carry_top }]
`,
      },
    ],
  },
  {
    id: 'snippet-playground',
    name: 'RapidRTL Snippet-Modus',
    subtitle: '1 Datei: Boilerplate-freies VHDL sofort visualisieren',
    files: [
      {
        id: 'snip-1',
        name: 'snippet_gate.vhd',
        content: `-- RapidRTL-Style Zero-Boilerplate VHDL Snippet!
-- Kein entity/architecture Header noetig: Ports & Takt werden automatisch erkannt.

signal q_reg : std_logic := '0';

led_and <= sw_a and sw_b;
led_xor <= sw_a xor sw_b;

process(clk)
begin
  if rising_edge(clk) then
    if rst = '1' then
      q_reg <= '0';
    else
      q_reg <= sw_a xor q_reg;
    end if;
  end if;
end process;

led_q <= q_reg;
`,
      },
    ],
  },
  {
    id: 'hka-latch-adder',
    name: '4-Bit Latch-Addierer (HKA Labor)',
    subtitle: 'VHDL-2008 + Cmod A7-15T XDC + Testbench (Half/Fulladder & Latch)',
    topEntity: 'top_level',
    files: [
      {
        id: 'hka-ha',
        name: 'halfadder.vhd',
        category: 'design',
        content: `library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity halfadder is
  port (
    a       : in  std_logic;
    b       : in  std_logic;
    summand : out std_logic;
    carry   : out std_logic
  );
end entity halfadder;

architecture Behavioral of halfadder is
begin
  summand <= a xor b;
  carry   <= a and b;
end architecture Behavioral;
`,
      },
      {
        id: 'hka-fa',
        name: 'fulladder.vhd',
        category: 'design',
        content: `library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity fulladder is
  port (
    a       : in  std_logic;
    b       : in  std_logic;
    cin     : in  std_logic;
    summand : out std_logic;
    carry   : out std_logic
  );
end entity fulladder;

architecture Behavioral of fulladder is
begin
  summand <= (a xor b) xor cin;
  carry   <= (a and b) or ((a xor b) and cin);
end architecture Behavioral;
`,
      },
      {
        id: 'hka-latch',
        name: 'latch_4bit.vhd',
        category: 'design',
        content: `library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity latch_4bit is
  port (
    data_in  : in  std_logic_vector(3 downto 0);
    gate     : in  std_logic;
    data_out : out std_logic_vector(3 downto 0)
  );
end entity latch_4bit;

architecture Behavioral of latch_4bit is
begin
  data_out <= data_in when gate = '1' else data_out;
end architecture Behavioral;
`,
      },
      {
        id: 'hka-adder',
        name: 'adder_4bit.vhd',
        category: 'design',
        content: `library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity adder_4bit is
  port (
    a, b    : in  std_logic_vector(3 downto 0);
    summand : out std_logic_vector(3 downto 0);
    carry   : out std_logic
  );
end entity adder_4bit;

architecture Behavioral of adder_4bit is
  component fulladder is
    port (a, b, cin : in std_logic; summand, carry : out std_logic);
  end component;
  component halfadder is
    port (a, b : in std_logic; summand, carry : out std_logic);
  end component;
  signal carry_output : std_logic_vector(3 downto 0);
begin
  firsthalfadder : halfadder port map (
    a => a(0), b => b(0), summand => summand(0), carry => carry_output(0)
  );

  addergen : for i in 1 to 3 generate
    fulladder_x : fulladder port map (
      a       => a(i),
      b       => b(i),
      cin     => carry_output(i - 1),
      summand => summand(i),
      carry   => carry_output(i)
    );
  end generate;

  carry <= carry_output(3);
end architecture Behavioral;
`,
      },
      {
        id: 'hka-top',
        name: 'top_level.vhd',
        category: 'design',
        content: `library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity top_level is
  port (
    btn0   : in  std_logic;
    btn1   : in  std_logic;
    switch : in  std_logic_vector(3 downto 0);
    led    : out std_logic_vector(4 downto 0)
  );
end entity top_level;

architecture Behavioral of top_level is
  signal summand_a_latched : std_logic_vector(3 downto 0);
  signal summand_b_latched : std_logic_vector(3 downto 0);
begin
  summand_a_latch_instance : entity work.latch_4bit
    port map (data_in => switch, gate => btn0, data_out => summand_a_latched);

  summand_b_latch_instance : entity work.latch_4bit
    port map (data_in => switch, gate => btn1, data_out => summand_b_latched);

  adder_instance : entity work.adder_4bit
    port map (
      a       => summand_a_latched,
      b       => summand_b_latched,
      summand => led(3 downto 0),
      carry   => led(4)
    );
end architecture Behavioral;
`,
      },
      {
        id: 'hka-xdc',
        name: 'cmod_a7_adder.xdc',
        category: 'constraint',
        content: `## Digilent Cmod A7-15T (Xilinx Artix-7 xc7a15tcpg236-1)
## Labor Digitaltechnik HKA - 4-Bit Latch-Addierer

set_property -dict { PACKAGE_PIN A18 IOSTANDARD LVCMOS33 } [get_ports { btn0 }]
set_property -dict { PACKAGE_PIN B18 IOSTANDARD LVCMOS33 } [get_ports { btn1 }]

set_property -dict { PACKAGE_PIN M3  IOSTANDARD LVCMOS33 } [get_ports { switch[0] }]
set_property -dict { PACKAGE_PIN L3  IOSTANDARD LVCMOS33 } [get_ports { switch[1] }]
set_property -dict { PACKAGE_PIN A16 IOSTANDARD LVCMOS33 } [get_ports { switch[2] }]
set_property -dict { PACKAGE_PIN K3  IOSTANDARD LVCMOS33 } [get_ports { switch[3] }]

set_property -dict { PACKAGE_PIN A17 IOSTANDARD LVCMOS33 } [get_ports { led[0] }]
set_property -dict { PACKAGE_PIN C16 IOSTANDARD LVCMOS33 } [get_ports { led[1] }]
set_property -dict { PACKAGE_PIN R3  IOSTANDARD LVCMOS33 } [get_ports { led[2] }]
set_property -dict { PACKAGE_PIN T3  IOSTANDARD LVCMOS33 } [get_ports { led[3] }]
set_property -dict { PACKAGE_PIN R2  IOSTANDARD LVCMOS33 } [get_ports { led[4] }]
`,
      },
      {
        id: 'hka-tb',
        name: 'tb_top_level.vhd',
        category: 'simulation',
        content: `-- VHDL-2008 Testbench · 4-Bit Latch-Addierer (Labor Digitaltechnik HKA)
library IEEE;
use IEEE.STD_LOGIC_1164.ALL;

entity tb_top_level is
end entity tb_top_level;

architecture sim of tb_top_level is
  signal s_btn0   : std_logic := '0';
  signal s_btn1   : std_logic := '0';
  signal s_switch : std_logic_vector(3 downto 0) := "0000";
  signal s_led    : std_logic_vector(4 downto 0);
begin
  uut : entity work.top_level
    port map (
      btn0   => s_btn0,
      btn1   => s_btn1,
      switch => s_switch,
      led    => s_led
    );

  stim_proc : process
  begin
    -- Summand A = 5 (0101)
    s_switch <= "0101";
    s_btn0   <= '1';
    wait for 10 ns;
    s_btn0   <= '0';

    -- Summand B = 7 (0111)
    s_switch <= "0111";
    s_btn1   <= '1';
    wait for 10 ns;
    s_btn1   <= '0';
    wait for 10 ns;
    assert s_led = "01100" report "5 + 7 muss 12 (01100) ergeben" severity error;

    -- Summand A = 15 (1111) + B = 1 (0001) => 16 (10000)
    s_switch <= "1111";
    s_btn0   <= '1';
    wait for 10 ns;
    s_btn0   <= '0';
    s_switch <= "0001";
    s_btn1   <= '1';
    wait for 10 ns;
    s_btn1   <= '0';
    wait for 10 ns;
    assert s_led = "10000" report "15 + 1 muss 16 (10000) ergeben" severity error;

    report "HKA 4-Bit Latch-Addierer Testbench bestanden!" severity note;
    wait;
  end process stim_proc;
end architecture sim;
`,
      },
    ],
  },
];
