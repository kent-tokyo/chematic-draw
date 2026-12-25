//! E/Z in the DTO. There is no field for it: like the core's SMILES reader,
//! the single bonds next to a double bond carry direction codes (stereo 1/2).
//! These functions derive those codes from the 2D coordinates.

use std::cell::OnceCell;
use std::collections::{HashMap, VecDeque};

use crate::{AtomDto, MoleculeDto};

/// Which double bonds to (re)code.
#[derive(Clone, Copy)]
pub(crate) enum Which<'a> {
    /// Every double bond with a drawn geometry: coordinates from a file.
    All,
    /// Only those that already state a geometry, which the atoms may have
    /// been moved away from since.
    Stated,
    /// These bond indices: geometry the source stated but the DTO lost.
    These(&'a [usize]),
}

struct Graph<'a> {
    dto: &'a MoleculeDto,
    /// Bond indices at each atom id.
    at: std::collections::HashMap<u32, Vec<usize>>,
    /// Position in `dto.atoms` of each atom id.
    index: HashMap<u32, usize>,
    /// See `atom_classes`; most molecules never need them.
    classes: OnceCell<Vec<u32>>,
}

impl<'a> Graph<'a> {
    fn new(dto: &'a MoleculeDto) -> Self {
        let mut at: std::collections::HashMap<u32, Vec<usize>> = Default::default();
        for (i, bond) in dto.bonds.iter().enumerate() {
            at.entry(bond.from).or_default().push(i);
            at.entry(bond.to).or_default().push(i);
        }
        let index = dto.atoms.iter().enumerate().map(|(i, a)| (a.id, i)).collect();
        Self { dto, at, index, classes: OnceCell::new() }
    }

    fn atom(&self, id: u32) -> Option<&'a AtomDto> {
        self.index.get(&id).map(|&i| &self.dto.atoms[i])
    }

    /// Equal for atoms in equivalent positions of the graph.
    fn class(&self, atom: u32) -> Option<u32> {
        let &i = self.index.get(&atom)?;
        Some(self.classes.get_or_init(|| atom_classes(self))[i])
    }

    fn bonds(&self, atom: u32) -> &[usize] {
        self.at.get(&atom).map_or(&[], Vec::as_slice)
    }

    fn other(&self, bond: usize, atom: u32) -> u32 {
        let bond = &self.dto.bonds[bond];
        if bond.from == atom {
            bond.to
        } else {
            bond.from
        }
    }

    /// The single bonds at one end of a double bond.
    fn singles(&self, end: u32) -> Vec<usize> {
        self.bonds(end)
            .iter()
            .copied()
            .filter(|&s| self.dto.bonds[s].order == 1)
            .collect()
    }

    /// Whether double bond `i` can be E or Z at all: C or N at both ends, a
    /// substituent on each, no allene, not in a small ring, and no end with
    /// two identical substituents.
    fn can_be_e_or_z(&self, i: usize) -> bool {
        let bond = &self.dto.bonds[i];
        let carbon_or_nitrogen = |id: u32| {
            self.atom(id)
                .is_some_and(|a| matches!(a.element.as_str(), "C" | "N"))
        };
        let substituted = |end: u32| {
            self.doubles_at(end) == 1
                && carbon_or_nitrogen(end)
                && match self.singles(end)[..] {
                    [] => false,
                    [one] => self.index.contains_key(&self.other(one, end)),
                    _ => true,
                }
        };
        let distinct = |end: u32| match self.singles(end)[..] {
            [one, two, ..] => {
                self.class(self.other(one, end)) != self.class(self.other(two, end))
            }
            _ => true,
        };
        bond.order == 2
            && substituted(bond.from)
            && substituted(bond.to)
            && !self.in_small_ring(i)
            && distinct(bond.from)
            && distinct(bond.to)
    }

    /// Whether the two single bonds at `end` close a ring through it that
    /// carries branches: the arms look alike in the graph but the drawing can
    /// still state a configuration, as for 4-methylcyclohexanone oxime.
    fn equal_arms_of_a_branched_ring(&self, end: u32) -> bool {
        let [one, two] = self.singles(end)[..] else {
            return false;
        };
        let goal = self.other(two, end);
        let mut seen = std::collections::HashSet::from([end]);
        let mut queue = vec![self.other(one, end)];
        let (mut closes, mut branched) = (false, false);
        while let Some(atom) = queue.pop() {
            if !seen.insert(atom) {
                continue;
            }
            closes |= atom == goal;
            branched |= self.bonds(atom).len() >= 3;
            queue.extend(self.bonds(atom).iter().map(|&i| self.other(i, atom)));
        }
        closes && branched
    }

    /// `can_be_e_or_z`, or a double bond whose configuration InChI would take
    /// from the drawing because one end sits in a branched ring.
    fn drawing_could_state(&self, i: usize) -> bool {
        let bond = &self.dto.bonds[i];
        if self.can_be_e_or_z(i) {
            return true;
        }
        let carbon_or_nitrogen = |id: u32| {
            self.atom(id)
                .is_some_and(|a| matches!(a.element.as_str(), "C" | "N"))
        };
        let ends = [bond.from, bond.to];
        bond.order == 2
            && ends.iter().all(|&end| {
                self.doubles_at(end) == 1
                    && carbon_or_nitrogen(end)
                    && !self.singles(end).is_empty()
            })
            && !self.in_small_ring(i)
            && ends.iter().any(|&end| self.equal_arms_of_a_branched_ring(end))
    }

    fn point(&self, atom: u32) -> Option<(f64, f64)> {
        self.atom(atom).map(|a| (a.x, a.y))
    }

    fn doubles_at(&self, atom: u32) -> usize {
        self.bonds(atom)
            .iter()
            .filter(|&&i| self.dto.bonds[i].order == 2)
            .count()
    }

    /// Whether a stereocentre of the same molecule has a wedge or hash, which
    /// may tell apart two substituents that are equal in the graph.
    fn wedge_in_molecule(&self, atom: u32) -> bool {
        // Most molecules have no wedge to look for.
        if self.dto.bonds.iter().all(|b| b.stereo == 0) {
            return false;
        }
        let mut seen = std::collections::HashSet::from([atom]);
        let mut queue = vec![atom];
        while let Some(id) = queue.pop() {
            for &i in self.bonds(id) {
                if self.is_real_wedge(i) {
                    return true;
                }
                let next = self.other(i, id);
                if seen.insert(next) {
                    queue.push(next);
                }
            }
        }
        false
    }

    /// A wedge or hash of a stereocentre, which must not be reused.
    fn is_real_wedge(&self, bond: usize) -> bool {
        let b = &self.dto.bonds[bond];
        b.stereo != 0 && self.can_be_centre(b.from)
    }

    /// An end of a double bond that can be E or Z (not C=O or S=O).
    fn has_geometry(&self, atom: u32) -> bool {
        let carbon_or_nitrogen = |id: u32| {
            self.atom(id)
                .is_some_and(|a| matches!(a.element.as_str(), "C" | "N"))
        };
        self.bonds(atom).iter().any(|&i| {
            let b = &self.dto.bonds[i];
            b.order == 2 && carbon_or_nitrogen(b.from) && carbon_or_nitrogen(b.to)
        })
    }

    fn can_be_centre(&self, atom: u32) -> bool {
        let element = self.atom(atom).map(|a| a.element.as_str());
        let flat = matches!(element, Some("C" | "N")) && self.doubles_at(atom) > 0;
        self.bonds(atom).len() >= 3 && !flat
    }

    /// Whether the double bond closes a ring of seven atoms or fewer, where
    /// the geometry is fixed and SMILES does not state it.
    fn in_small_ring(&self, double: usize) -> bool {
        let (start, goal) = (self.dto.bonds[double].from, self.dto.bonds[double].to);
        // At most seven atoms deep: a list is quicker than a set.
        let mut seen = vec![start];
        let mut queue = VecDeque::from([(start, 0)]);
        while let Some((atom, length)) = queue.pop_front() {
            for &i in self.bonds(atom) {
                if i == double {
                    continue;
                }
                let next = self.other(i, atom);
                if next == goal {
                    return true;
                }
                if length + 1 < 6 && !seen.contains(&next) {
                    seen.push(next);
                    queue.push_back((next, length + 1));
                }
            }
        }
        false
    }
}

/// A number for each atom (in `dto.atoms` order) that is equal for atoms in
/// equivalent positions of the graph (colour refinement; stereo is not looked
/// at). Refining stops once a round splits no class.
fn atom_classes(graph: &Graph<'_>) -> Vec<u32> {
    /// Number the keys so that equal keys get equal numbers.
    fn rank<K: Ord>(keys: &[K]) -> (Vec<u32>, u32) {
        let mut order: Vec<usize> = (0..keys.len()).collect();
        order.sort_unstable_by(|&a, &b| keys[a].cmp(&keys[b]));
        let mut ranks = vec![0; keys.len()];
        let mut next = 0;
        for pair in order.windows(2) {
            next += u32::from(keys[pair[0]] != keys[pair[1]]);
            ranks[pair[1]] = next;
        }
        (ranks, next + 1)
    }
    let dto = graph.dto;
    let keys: Vec<_> = dto
        .atoms
        .iter()
        .map(|a| {
            let degree = graph.bonds(a.id).len();
            (&a.element, a.charge, a.isotope, a.hydrogen_count, &a.wildcard_label, degree)
        })
        .collect();
    let (mut classes, mut count) = rank(&keys);
    for _ in 0..dto.atoms.len().min(32) {
        let around: Vec<_> = dto
            .atoms
            .iter()
            .enumerate()
            .map(|(i, a)| {
                let mut around: Vec<(u8, Option<u32>)> = graph
                    .bonds(a.id)
                    .iter()
                    .map(|&b| {
                        let next = graph.index.get(&graph.other(b, a.id));
                        (dto.bonds[b].order, next.map(|&n| classes[n]))
                    })
                    .collect();
                around.sort_unstable();
                (classes[i], around)
            })
            .collect();
        let (refined, refined_count) = rank(&around);
        if refined_count == count {
            break;
        }
        (classes, count) = (refined, refined_count);
    }
    classes
}

/// Leave open every double bond that can be E or Z but has no direction mark
/// on both sides. For SMILES input, where writing no mark states nothing; a
/// layout must not turn into a configuration when the molecule is saved.
pub(crate) fn mark_unstated(dto: &mut MoleculeDto) {
    let graph = Graph::new(dto);
    let marked = |end: u32| {
        graph
            .singles(end)
            .iter()
            .any(|&s| dto.bonds[s].stereo != 0)
    };
    let open: Vec<usize> = dto
        .bonds
        .iter()
        .enumerate()
        .filter(|(i, b)| !(marked(b.from) && marked(b.to)) && graph.drawing_could_state(*i))
        .map(|(i, _)| i)
        .collect();
    for i in open {
        dto.bonds[i].either = true;
    }
}

/// Wedges or hashes that are the only single bond at one end of a double bond
/// whose geometry is drawn. They leave no bond there to carry that geometry.
pub(crate) fn blocking_wedges(dto: &MoleculeDto) -> Vec<usize> {
    let graph = Graph::new(dto);
    let mut found = Vec::new();
    for (i, bond) in dto.bonds.iter().enumerate() {
        if bond.order != 2 || bond.either || !graph.can_be_e_or_z(i) {
            continue;
        }
        for end in [bond.from, bond.to] {
            let singles = graph.singles(end);
            if singles.iter().all(|&s| graph.is_real_wedge(s)) {
                found.extend(singles);
            }
        }
    }
    found
}

/// Stereo code of a bond read in the direction `first` -> second atom.
fn read_code(from: &[u32], codes: &[u8], bond: usize, first: u32) -> u8 {
    match (codes[bond], from[bond] == first) {
        (0, _) => 0,
        (code, true) => code,
        (code, false) => 3 - code,
    }
}

/// Indices of the double bonds with a direction code on both sides. Only for a
/// DTO fresh from the parser, where no code is a wedge yet.
pub(crate) fn stated_double_bonds(dto: &MoleculeDto) -> Vec<usize> {
    let graph = Graph::new(dto);
    let coded = |end: u32| {
        graph
            .bonds(end)
            .iter()
            .any(|&s| dto.bonds[s].order == 1 && dto.bonds[s].stereo != 0)
    };
    dto.bonds
        .iter()
        .enumerate()
        .filter(|(_, b)| b.order == 2 && coded(b.from) && coded(b.to))
        .map(|(i, _)| i)
        .collect()
}

/// Turn each direction mark of a SMILES-parsed DTO so that it starts at its
/// double bond. A code starting at a stereocentre would be read as its wedge.
pub(crate) fn orient_marks(dto: &mut MoleculeDto) {
    let doubled: std::collections::HashSet<u32> = dto
        .bonds
        .iter()
        .filter(|b| b.order == 2)
        .flat_map(|b| [b.from, b.to])
        .collect();
    for bond in &mut dto.bonds {
        if bond.order == 1
            && bond.stereo != 0
            && !doubled.contains(&bond.from)
            && doubled.contains(&bond.to)
        {
            std::mem::swap(&mut bond.from, &mut bond.to);
            bond.stereo = 3 - bond.stereo;
        }
    }
}

/// Bonds whose stereo code states double-bond geometry rather than a wedge.
pub(crate) fn direction_marks(dto: &MoleculeDto) -> std::collections::HashSet<usize> {
    if dto.bonds.iter().all(|b| b.stereo == 0) {
        return Default::default();
    }
    let graph = Graph::new(dto);
    dto.bonds
        .iter()
        .enumerate()
        .filter(|(i, b)| {
            b.order == 1
                && b.stereo != 0
                && (graph.has_geometry(b.from) || graph.has_geometry(b.to))
                && !graph.is_real_wedge(*i)
        })
        .map(|(i, _)| i)
        .collect()
}

/// Invert the geometry at one end of a double bond by mirroring everything on
/// that end across the bond, so the drawing shows the change. `false` when the
/// atom has no double bond or a ring ties it to the other end.
pub(crate) fn mirror_end(dto: &mut MoleculeDto, atom: u32) -> bool {
    let graph = Graph::new(dto);
    let Some(axis) = graph
        .bonds(atom)
        .iter()
        .map(|&i| &dto.bonds[i])
        .find(|b| b.order == 2)
    else {
        return false;
    };
    let other = if axis.from == atom {
        axis.to
    } else {
        axis.from
    };
    let mut branch = std::collections::HashSet::new();
    let mut queue = vec![atom];
    while let Some(id) = queue.pop() {
        for &i in graph.bonds(id) {
            let b = &dto.bonds[i];
            let next = if b.from == id { b.to } else { b.from };
            if next == other && id != atom {
                return false;
            }
            if next != other && next != atom && branch.insert(next) {
                queue.push(next);
            }
        }
    }
    let at = |id: u32| dto.atoms.iter().find(|a| a.id == id).map(|a| (a.x, a.y));
    let (Some((px, py)), Some((qx, qy))) = (at(atom), at(other)) else {
        return false;
    };
    let (dx, dy) = (qx - px, qy - py);
    let length = dx * dx + dy * dy;
    if branch.is_empty() || length == 0.0 {
        return false;
    }
    for a in &mut dto.atoms {
        if branch.contains(&a.id) {
            let t = ((a.x - px) * dx + (a.y - py) * dy) / length;
            a.x = 2.0 * (px + t * dx) - a.x;
            a.y = 2.0 * (py + t * dy) - a.y;
        }
    }
    for b in &mut dto.bonds {
        if b.order == 2 && (b.from == atom || b.to == atom) {
            b.either = false;
        }
    }
    // A mirror image turns the wedges inside the branch over.
    for b in &mut dto.bonds {
        if b.order == 1 && (branch.contains(&b.from) || branch.contains(&b.to)) && b.stereo != 0 {
            b.stereo = 3 - b.stereo;
        }
    }
    true
}

pub(crate) fn code_double_bonds(dto: &mut MoleculeDto, which: Which<'_>) {
    let graph = Graph::new(dto);
    let mut codes: Vec<u8> = dto.bonds.iter().map(|b| b.stereo).collect();
    let mut targets = Vec::new();
    // Ends with two identical substituents have no E/Z to read from a drawing.
    // A wedge elsewhere may make them differ, so then nothing is skipped.
    let check = matches!(which, Which::All);
    for (i, bond) in dto.bonds.iter().enumerate() {
        if bond.order != 2
            || bond.either
            || (check && !graph.can_be_e_or_z(i) && !graph.wedge_in_molecule(bond.from))
        {
            continue;
        }
        let (a, b) = (bond.from, bond.to);
        let substituents = |end: u32| -> Vec<usize> {
            graph
                .bonds(end)
                .iter()
                .copied()
                .filter(|&s| dto.bonds[s].order == 1 && !graph.is_real_wedge(s))
                .collect()
        };
        let element = |id: u32| graph.atom(id).map(|x| x.element.as_str());
        let (left, right) = (substituents(a), substituents(b));
        if left.is_empty()
            || right.is_empty()
            || graph.doubles_at(a) > 1
            || graph.doubles_at(b) > 1
            || !matches!(element(a), Some("C" | "N"))
            || !matches!(element(b), Some("C" | "N"))
            || graph.in_small_ring(i)
        {
            continue;
        }
        let stated = |list: &[usize]| list.iter().any(|&s| dto.bonds[s].stereo != 0);
        let wanted = match which {
            Which::All => true,
            Which::Stated => stated(&left) && stated(&right),
            Which::These(bonds) => bonds.contains(&i),
        };
        if !wanted {
            continue;
        }
        targets.push((a, b, left, right));
    }
    // Drop the old codes first: they may no longer match the drawing.
    for (_, _, left, right) in &targets {
        for &s in left.iter().chain(right) {
            codes[s] = 0;
        }
    }
    let mut from: Vec<u32> = dto.bonds.iter().map(|b| b.from).collect();
    for (a, b, left, right) in &targets {
        let (Some(pa), Some(pb)) = (graph.point(*a), graph.point(*b)) else {
            continue;
        };
        let axis = (pb.0 - pa.0, pb.1 - pa.1);
        // +1 or -1 for the side of the double bond, 0 when in line with it.
        let side = |bond: usize, end: u32, origin: (f64, f64)| -> i8 {
            let Some(p) = graph.point(graph.other(bond, end)) else {
                return 0;
            };
            let v = (p.0 - origin.0, p.1 - origin.1);
            let cross = axis.0 * v.1 - axis.1 * v.0;
            let scale = axis.0.hypot(axis.1) * v.0.hypot(v.1);
            if scale == 0.0 || (cross / scale).abs() < 0.05 {
                0
            } else if cross > 0.0 {
                1
            } else {
                -1
            }
        };
        // A bond shared with a neighbouring double bond may be coded already.
        let pick = |list: &[usize], codes: &[u8]| {
            list.iter()
                .copied()
                .find(|&s| codes[s] != 0)
                .unwrap_or(list[0])
        };
        let (s, t) = (pick(left, &codes), pick(right, &codes));
        let (side_s, side_t) = (side(s, *a, pa), side(t, *b, pb));
        if side_s == 0 || side_t == 0 {
            continue;
        }
        // Read as substituent -> a and b -> substituent: equal codes mean trans.
        let trans = side_s != side_t;
        let first_s = graph.other(s, *a);
        let known_s = read_code(&from, &codes, s, first_s);
        let known_t = read_code(&from, &codes, t, *b);
        let flip = |code: u8| if trans { code } else { 3 - code };
        let (code_s, code_t) = match (known_s, known_t) {
            (0, 0) => (1, flip(1)),
            (0, known) => (flip(known), known),
            (known, _) => (known, flip(known)),
        };
        // Store each mark as starting at the double bond: a code starting at a
        // neighbouring stereocentre would be read as its wedge.
        codes[s] = 3 - code_s;
        codes[t] = code_t;
        from[s] = *a;
        from[t] = *b;
    }
    for ((bond, code), start) in dto.bonds.iter_mut().zip(codes).zip(from) {
        if bond.from != start {
            bond.to = bond.from;
            bond.from = start;
        }
        bond.stereo = code;
    }
}
